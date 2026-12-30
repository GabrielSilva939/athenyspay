'use server';

import { redirect } from 'next/navigation';
import { requirePermission, requireMerchant, createApiKey, revokeApiKey, setOneTimeSecret } from '@/lib/auth';
import { AppError, errorMessage, parseBRL } from '@/lib/util';
import { createPayment, refundPayment, markPaid, getPaymentForMerchant } from '@/lib/domain/payments';
import { resendAccess } from '@/lib/domain/delivery';
import { simulationEnabled } from '@/lib/domain/settings';
import { createPaymentLink, deactivateRepeatedLinks, deletePaymentLink, setPaymentLinkActive } from '@/lib/domain/links';
import { parseImage, saveCheckoutImage, setLinkPhoto } from '@/lib/domain/images';
import { updateProfile, submitForReview, updateBranding } from '@/lib/domain/merchants';
import { assertKycComplete } from '@/lib/domain/kyc';
import { requestWithdrawal } from '@/lib/domain/ledger';
import { createEndpoint, deactivateEndpoint, resendDelivery } from '@/lib/domain/webhooks';
import type { MerchantRow } from '@/lib/types';

const str = (fd: FormData, key: string) => String(fd.get(key) ?? '').trim();
function back(path: string, ok?: string): never {
  redirect(`${path}${ok ? `?ok=${encodeURIComponent(ok)}` : ''}`);
}
function fail(path: string, err: unknown): never {
  redirect(`${path}?erro=${encodeURIComponent(errorMessage(err))}`);
}

export async function createChargeAction(fd: FormData) {
  const path = '/dashboard/cobrancas/nova';
  let id: string;
  try {
    const { merchant } = await requirePermission('payments.create');
    const phone = str(fd, 'phone').replace(/\D/g, '');
    if (phone && !/^(55)?\d{10,11}$/.test(phone)) throw new AppError('Confira o celular do comprador, com DDD.', 400, 'invalid_customer');
    const { payment } = await createPayment(merchant, {
      amountCents: parseBRL(str(fd, 'amount')),
      customerName: str(fd, 'customer'),
      customerEmail: str(fd, 'email') || null,
      customerDocument: str(fd, 'document') || null,
      description: str(fd, 'description') || null,
      ...(phone ? { metadata: { phone } } : {}),
      actor: { type: 'merchant', id: merchant.id },
    });
    id = payment.id;
  } catch (err) {
    fail(path, err);
  }
  redirect(`/dashboard/cobrancas/${id}?ok=${encodeURIComponent('Cobrança criada. Compartilhe o Pix com o cliente.')}`);
}

export async function simulatePaymentAction(fd: FormData) {
  const id = str(fd, 'id');
  const path = `/dashboard/cobrancas/${id}`;
  try {
    const { merchant } = await requirePermission('payments.create');
    if (!simulationEnabled()) throw new Error('Simulação desativada neste ambiente.');
    const p = await getPaymentForMerchant(merchant.id, id);
    if (!p) throw new Error('Cobrança não encontrada.');
    await markPaid(p.id, 'simulation');
  } catch (err) {
    fail(path, err);
  }
  back(path, 'Pagamento simulado com sucesso.');
}

export async function refundAction(fd: FormData) {
  const id = str(fd, 'id');
  const path = `/dashboard/cobrancas/${id}`;
  try {
    const { merchant, user } = await requirePermission('payments.refund');
    await refundPayment(merchant, id, { type: 'merchant', id: user.id });
  } catch (err) {
    fail(path, err);
  }
  back(path, 'Reembolso registrado e saldo ajustado. Falta devolver o Pix ao cliente, que ainda não é automático.');
}

export async function resendAccessAction(fd: FormData) {
  const id = str(fd, 'id');
  const path = `/dashboard/cobrancas/${id}`;
  let message = '';
  try {
    const { merchant, user } = await requirePermission('links.manage');
    const payment = await getPaymentForMerchant(merchant.id, id);
    if (!payment) throw new AppError('Cobrança não encontrada.', 404, 'not_found');
    const { to, sent } = await resendAccess(merchant, payment, str(fd, 'email'), user.id);
    message = sent ? `Acesso enviado para ${to}.` : `O e-mail para ${to} está na fila e sai na próxima tentativa.`;
  } catch (err) {
    fail(path, err);
  }
  back(path, message);
}

export async function createLinkAction(_prev: { error: string } | null, fd: FormData): Promise<{ error: string }> {
  const path = '/dashboard/links';
  let id: string;
  let photoSaved = true;
  try {
    const { merchant, user } = await requirePermission('links.manage');
    const image = str(fd, 'imageData');
    if (image) parseImage(image); // antes de criar, para não sobrar um link sem a foto escolhida
    id = await createPaymentLink(merchant.id, str(fd, 'name'), str(fd, 'description'), parseBRL(str(fd, 'amount')), user.id);
    if (image) {
      // O link já existe: uma falha aqui vira aviso, senão a pessoa criaria outro igual.
      photoSaved = await saveCheckoutImage(merchant.id, id, image).then((url) => setLinkPhoto(id, url)).then(() => true, () => false);
    }
  } catch (err) {
    // O erro volta para a janela aberta, sem perder o que foi digitado.
    return { error: errorMessage(err) };
  }
  const warning = photoSaved ? '' : `&erro=${encodeURIComponent('O link foi criado, mas a foto não foi salva. Envie de novo em Editar checkout.')}`;
  redirect(`${path}?novo=${encodeURIComponent(id)}${warning}`);
}

/** Volta para a aba da lista em que a pessoa estava. */
function linksBack(fd: FormData, key: 'ok' | 'erro', msg: string): never {
  const q = new URLSearchParams();
  const aba = str(fd, 'aba');
  if (aba === 'desativados' || aba === 'produtos') q.set('aba', aba);
  if (str(fd, 'q')) q.set('q', str(fd, 'q').slice(0, 60));
  q.set(key, msg);
  redirect(`/dashboard/links?${q}`);
}

export async function deleteLinkAction(fd: FormData) {
  try {
    const { merchant, user } = await requirePermission('links.manage');
    await deletePaymentLink(merchant.id, str(fd, 'id'), user.id);
  } catch (err) {
    linksBack(fd, 'erro', errorMessage(err));
  }
  linksBack(fd, 'ok', 'Link excluído.');
}

export async function deactivateRepeatedLinksAction(fd: FormData) {
  let n = 0;
  try {
    const { merchant, user } = await requirePermission('links.manage');
    n = await deactivateRepeatedLinks(merchant.id, user.id);
  } catch (err) {
    linksBack(fd, 'erro', errorMessage(err));
  }
  linksBack(fd, 'ok', n === 1 ? '1 link repetido foi desativado.' : `${n} links repetidos foram desativados.`);
}

/** Chamada direto pela chave da lista, sem recarregar a página: a tela já mudou quando a resposta chega. */
export async function toggleLinkAction(id: string, active: boolean): Promise<{ error?: string }> {
  try {
    const { merchant, user } = await requirePermission('links.manage');
    await setPaymentLinkActive(merchant.id, String(id), active === true, user.id);
    return {};
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

export async function saveProfileAction(fd: FormData) {
  const path = '/dashboard/cadastro';
  try {
    const { merchant } = await requirePermission('settings.manage');
    await updateProfile(merchant.id, {
      brandName: str(fd, 'brand_name'),
      legalName: str(fd, 'legal_name'),
      document: str(fd, 'document'),
      website: str(fd, 'website'),
      phone: str(fd, 'phone'),
      withdrawalPixKey: str(fd, 'withdrawal_pix_key'),
    });
  } catch (err) {
    fail(path, err);
  }
  back(path, 'Dados salvos.');
}

export async function submitReviewAction() {
  const path = '/dashboard/cadastro';
  try {
    const { merchant } = await requirePermission('settings.manage');
    await assertKycComplete(merchant as MerchantRow);
    await submitForReview(merchant as MerchantRow);
  } catch (err) {
    fail(path, err);
  }
  back(path, 'Cadastro enviado para análise.');
}

export async function saveBrandingAction(fd: FormData) {
  const path = '/dashboard/configuracoes';
  try {
    const { merchant } = await requirePermission('settings.manage');
    await updateBranding(merchant.id, str(fd, 'brand_color') || '#ff7a00', str(fd, 'imageData') || (fd.get('removeImage') ? null : undefined));
  } catch (err) {
    fail(path, err);
  }
  back(path, 'Marca atualizada. O checkout já usa as novas cores.');
}

export async function requestWithdrawalAction(fd: FormData) {
  const path = '/dashboard/financeiro';
  try {
    const { merchant } = await requirePermission('finance.withdraw');
    await requestWithdrawal(merchant, parseBRL(str(fd, 'amount')), str(fd, 'pix_key'));
  } catch (err) {
    fail(path, err);
  }
  back(path, 'Saque solicitado. Ele entra em análise.');
}

export async function createApiKeyAction(fd: FormData) {
  const path = '/dashboard/api-keys';
  let secret: string;
  try {
    const { merchant, user } = await requirePermission('api_keys.manage');
    secret = await createApiKey(merchant.id, str(fd, 'label'), user.id, fd.getAll('scope').map(String));
  } catch (err) {
    fail(path, err);
  }
  await setOneTimeSecret('api_key', secret);
  back(path, 'Chave criada. Copie agora: ela não será exibida novamente.');
}

export async function revokeApiKeyAction(fd: FormData) {
  const path = '/dashboard/api-keys';
  try {
    const { merchant, user } = await requirePermission('api_keys.manage');
    await revokeApiKey(merchant.id, str(fd, 'id'), user.id);
  } catch (err) {
    fail(path, err);
  }
  back(path, 'Chave revogada.');
}

export async function createWebhookAction(fd: FormData) {
  const path = '/dashboard/webhooks';
  let secret: string;
  try {
    const { merchant, user } = await requirePermission('webhooks.manage');
    const events = fd.getAll('events').map(String);
    const created = await createEndpoint(merchant.id, str(fd, 'url'), events, user.id);
    secret = created.secret;
  } catch (err) {
    fail(path, err);
  }
  await setOneTimeSecret('webhook_secret', secret);
  back(path, 'Endpoint criado. Copie o segredo de assinatura agora.');
}

export async function deactivateWebhookAction(fd: FormData) {
  const path = '/dashboard/webhooks';
  try {
    const { merchant, user } = await requirePermission('webhooks.manage');
    await deactivateEndpoint(merchant.id, str(fd, 'id'), user.id);
  } catch (err) {
    fail(path, err);
  }
  back(path, 'Endpoint desativado.');
}

export async function resendWebhookAction(fd: FormData) {
  const path = '/dashboard/webhooks';
  let delivered = false;
  try {
    const { merchant } = await requirePermission('webhooks.manage');
    delivered = await resendDelivery(merchant.id, str(fd, 'id'));
  } catch (err) {
    fail(path, err);
  }
  back(path, delivered ? 'Evento reenviado com sucesso.' : 'Reenvio feito, mas o endpoint ainda não respondeu com 2xx.');
}
