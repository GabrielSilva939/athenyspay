'use server';

import { redirect } from 'next/navigation';
import { requirePermission, requireMerchant, createApiKey, revokeApiKey, setOneTimeSecret } from '@/lib/auth';
import { errorMessage, parseBRL } from '@/lib/util';
import { createPayment, refundPayment, markPaid, getPaymentForMerchant } from '@/lib/domain/payments';
import { simulationEnabled } from '@/lib/domain/settings';
import { createPaymentLink, setPaymentLinkActive } from '@/lib/domain/links';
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
    const { payment } = await createPayment(merchant, {
      amountCents: parseBRL(str(fd, 'amount')),
      customerName: str(fd, 'customer'),
      customerEmail: str(fd, 'email') || null,
      customerDocument: str(fd, 'document') || null,
      description: str(fd, 'description') || null,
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
  back(path, 'Reembolso realizado e saldo ajustado.');
}

export async function createLinkAction(fd: FormData) {
  const path = '/dashboard/links';
  let id: string;
  try {
    const { merchant, user } = await requirePermission('links.manage');
    id = await createPaymentLink(merchant.id, str(fd, 'name'), str(fd, 'description'), parseBRL(str(fd, 'amount')), user.id);
  } catch (err) {
    fail(path, err);
  }
  redirect(`${path}?novo=${encodeURIComponent(id)}`);
}

export async function toggleLinkAction(fd: FormData) {
  const path = '/dashboard/links';
  try {
    const { merchant, user } = await requirePermission('links.manage');
    await setPaymentLinkActive(merchant.id, str(fd, 'id'), str(fd, 'active') !== '1', user.id);
  } catch (err) {
    fail(path, err);
  }
  back(path, 'Link atualizado.');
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
    await updateBranding(merchant.id, str(fd, 'brand_color') || '#ff7a00', str(fd, 'brand_logo_url'));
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
