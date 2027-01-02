'use server';

import { redirect, RedirectType } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireAdmin, setOneTimeSecret } from '@/lib/auth';
import { db } from '@/lib/db';
import { AppError, errorMessage, parseBRL } from '@/lib/util';
import { confirmWithCode, endHubSession, HUB, issueBackupCodes, resetApp } from '@/lib/domain/hub';
import { blockVisit, unblockVisit } from '@/lib/domain/hub-visits';
import { blockMerchant, closeMerchant, reopenMerchant, reviewMerchant, reviewQueue, unblockMerchant, updateMerchantFees } from '@/lib/domain/merchants';
import { adminReply, setTicketClosed } from '@/lib/domain/support-tickets';
import { reviewWithdrawal, type WithdrawalAction } from '@/lib/domain/ledger';
import { nameRoute, setMerchantRoutes, setNewAccountsGetRoutes, setPixRouteOn } from '@/lib/domain/pix-route';
import { setDefaultWithdrawalFee, setMerchantWithdrawalFee, setWithdrawalMin } from '@/lib/domain/withdrawal-fee';
import { getSettings, setSetting } from '@/lib/domain/settings';
import { parsePreviewPlan, schedulePushPreview } from '@/lib/domain/push-preview';
import { protectExisting } from '@/lib/domain/encryption';
import { audit } from '@/lib/domain/audit';
import { approvePendingKyc, askForFix, assertKycApproved } from '@/lib/domain/kyc';
import { provisionApprovedMerchant } from '@/lib/domain/provider';

const str = (fd: FormData, key: string) => String(fd.get(key) ?? '').trim();
function fail(path: string, err: unknown): never {
  redirect(`${path}?erro=${encodeURIComponent(errorMessage(err))}`);
}
function back(path: string, ok: string): never {
  redirect(`${path}?ok=${encodeURIComponent(ok)}`);
}

/** Depois da decisão: abre o próximo da fila ou, se acabou, volta para a lista. A tela já decidida sai do histórico. */
async function toNext(id: string, after: string, done: string): Promise<never> {
  const queue = (await reviewQueue()).filter((m) => m.id !== id);
  const next = queue.find((m) => m.id === after) ?? queue[0];
  const message = next ? `${done} Este é o próximo da fila.` : `${done} Não há mais cadastros esperando.`;
  redirect(`${HUB}/sellers${next ? `/${next.id}` : ''}?ok=${encodeURIComponent(message)}`, RedirectType.replace);
}

export async function approveMerchantAction(fd: FormData) {
  const id = str(fd, 'id');
  let name = '';
  try {
    const admin = await requireAdmin();
    // Um clique: aprova os documentos pendentes e depois confere se todos os obrigatórios ficaram aprovados.
    await approvePendingKyc(id, admin.id);
    await assertKycApproved(id);
    // As rotas do Pix são escolhidas na mesma tela. Sem o campo, ficam como estão.
    if (str(fd, 'routes_form') === '1') await setMerchantRoutes(id, fd.getAll('routes').map(String), str(fd, 'primary') || null, admin.id);
    await reviewMerchant(id, 'approve', admin.id);
    // Com parceiro configurado, cria a conta de recebimento. Falha aqui não desfaz a aprovação (fica pendente).
    await provisionApprovedMerchant(id).catch(() => undefined);
    name = await brandName(id);
  } catch (err) {
    fail(`${HUB}/sellers/${id}`, err);
  }
  await toNext(id, str(fd, 'after'), `${name} foi aprovada.`);
}

export async function askFixAction(fd: FormData) {
  const id = str(fd, 'id');
  let name = '';
  try {
    const admin = await requireAdmin();
    await askForFix(id, fd.getAll('wrong').map(String), str(fd, 'note').slice(0, 300), admin.id);
    name = await brandName(id);
  } catch (err) {
    fail(`${HUB}/sellers/${id}`, err);
  }
  await toNext(id, str(fd, 'after'), `Pedido enviado para ${name}.`);
}

const brandName = async (id: string) => (await db().first<{ brand_name: string }>('SELECT brand_name FROM merchants WHERE id = ?', [id]))?.brand_name ?? 'A loja';

export type FormResult = { ok?: string; erro?: string };

function parseFee(fd: FormData): { bps: number; fixed: number } {
  const percent = Number(str(fd, 'fee_percent').replace(',', '.'));
  if (!str(fd, 'fee_percent') || !Number.isFinite(percent)) throw new AppError('Taxa percentual inválida.');
  return { bps: Math.round(percent * 100), fixed: parseBRL(str(fd, 'fixed_fee') || '0') };
}

/** Taxa do Pix de um seller, sem sair da tela. A cobrança seguinte já nasce com ela. */
export async function updateFeesAction(_: FormResult, fd: FormData): Promise<FormResult> {
  const admin = await requireAdmin();
  try {
    const { bps, fixed } = parseFee(fd);
    await updateMerchantFees(str(fd, 'id'), bps, fixed, admin.id);
  } catch (err) {
    return { erro: errorMessage(err) };
  }
  revalidatePath(HUB, 'layout');
  return { ok: 'Já está valendo' };
}

/** Taxa de quem criar conta daqui para a frente. */
export async function updateDefaultFeeAction(_: FormResult, fd: FormData): Promise<FormResult> {
  const admin = await requireAdmin();
  try {
    const { bps, fixed } = parseFee(fd);
    if (bps < 0 || bps > 2000) throw new AppError('A taxa percentual vai de 0 a 20%.');
    if (fixed < 0 || fixed > 10_000) throw new AppError('A taxa fixa vai de R$ 0,00 a R$ 100,00.');
    await setSetting('default_fee_bps', String(bps));
    await setSetting('default_fixed_fee_cents', String(fixed));
    await audit({ actorType: 'admin', actorId: admin.id, action: 'settings.default_fee', details: { bps, fixed } });
  } catch (err) {
    return { erro: errorMessage(err) };
  }
  revalidatePath(HUB, 'layout');
  return { ok: 'Vale para contas novas' };
}

/** Taxa de saque de todas as lojas sem taxa própria. O saque já pedido fica com a taxa cobrada na hora. */
export async function updateDefaultWithdrawalFeeAction(_: FormResult, fd: FormData): Promise<FormResult> {
  const admin = await requireAdmin();
  try {
    if (!str(fd, 'withdrawal_fee')) throw new AppError('Informe a taxa de saque.');
    await setDefaultWithdrawalFee(parseBRL(str(fd, 'withdrawal_fee')), admin.id);
  } catch (err) {
    return { erro: errorMessage(err) };
  }
  revalidatePath(HUB, 'layout');
  return { ok: 'Vale nos próximos saques' };
}

/** Menor saque que o seller pode pedir. */
export async function updateWithdrawalMinAction(_: FormResult, fd: FormData): Promise<FormResult> {
  const admin = await requireAdmin();
  try {
    if (!str(fd, 'withdrawal_min')) throw new AppError('Informe o saque mínimo.');
    await setWithdrawalMin(parseBRL(str(fd, 'withdrawal_min')), admin.id);
  } catch (err) {
    return { erro: errorMessage(err) };
  }
  revalidatePath(HUB, 'layout');
  return { ok: 'Vale nos próximos saques' };
}

/** Taxa de saque de uma loja. Vazio volta para a padrão. */
export async function updateWithdrawalFeeAction(_: FormResult, fd: FormData): Promise<FormResult> {
  const admin = await requireAdmin();
  const raw = str(fd, 'withdrawal_fee');
  try {
    await setMerchantWithdrawalFee(str(fd, 'id'), raw ? parseBRL(raw) : null, admin.id);
  } catch (err) {
    return { erro: errorMessage(err) };
  }
  revalidatePath(HUB, 'layout');
  return { ok: raw ? 'Já está valendo' : 'Voltou para a padrão' };
}

/** Rotas do Pix de uma conta, sem sair da tela. */
export async function setMerchantRoutesAction(_: FormResult, fd: FormData): Promise<FormResult> {
  const admin = await requireAdmin();
  try {
    await setMerchantRoutes(str(fd, 'id'), fd.getAll('routes').map(String), str(fd, 'primary') || null, admin.id);
  } catch (err) {
    return { erro: errorMessage(err) };
  }
  revalidatePath(HUB, 'layout');
  return { ok: 'Já está valendo' };
}

export async function newAccountsAction(fd: FormData) {
  const on = str(fd, 'on') === '1';
  try {
    await setNewAccountsGetRoutes(on, (await requireAdmin()).id);
  } catch (err) {
    fail(`${HUB}/rotas`, err);
  }
  back(`${HUB}/rotas`, on ? 'Conta nova já começa com todas as rotas.' : 'Conta nova começa sem rota, até vocês liberarem.');
}

export async function nameRouteAction(fd: FormData) {
  try {
    await nameRoute(str(fd, 'route'), str(fd, 'nick'), (await requireAdmin()).id);
  } catch (err) {
    fail(`${HUB}/rotas`, err);
  }
  back(`${HUB}/rotas`, 'Nome salvo. Só a equipe vê.');
}

export async function blockSellerAction(fd: FormData) {
  const id = str(fd, 'id');
  const path = `${HUB}/sellers/${id}`;
  try {
    await blockMerchant(id, (await requireAdmin()).id, str(fd, 'reason'));
  } catch (err) {
    fail(path, err);
  }
  back(path, 'Conta bloqueada. Os checkouts dela pararam de vender.');
}

export async function unblockSellerAction(fd: FormData) {
  const id = str(fd, 'id');
  const path = `${HUB}/sellers/${id}`;
  try {
    await unblockMerchant(id, (await requireAdmin()).id);
  } catch (err) {
    fail(path, err);
  }
  back(path, 'Conta liberada.');
}

/** Excluir pede o nome da loja e o código do celular. */
export async function closeSellerAction(fd: FormData) {
  const id = str(fd, 'id');
  const path = `${HUB}/sellers/${id}`;
  try {
    const admin = await requireAdmin();
    const m = await db().first<{ brand_name: string }>('SELECT brand_name FROM merchants WHERE id = ?', [id]);
    if (!m || str(fd, 'confirm').toLowerCase() !== m.brand_name.trim().toLowerCase()) throw new AppError('O nome digitado não é igual ao da loja.');
    await confirmWithCode(admin.id, str(fd, 'code'));
    await closeMerchant(id, admin.id, str(fd, 'with_balance') === '1');
  } catch (err) {
    fail(path, err);
  }
  back(path, 'Conta excluída. Ninguém mais entra com ela, e as vendas continuam guardadas.');
}

/** Avisos de venda de exemplo, para ver como chegam no celular. Não cria venda nem mexe no saldo. */
export async function pushPreviewAction(fd: FormData) {
  const id = str(fd, 'id');
  const path = `${HUB}/sellers/${id}`;
  let count = 0;
  try {
    const admin = await requireAdmin();
    const plan = parsePreviewPlan(str(fd, 'sales'), str(fd, 'seconds'), str(fd, 'minutes'));
    await confirmWithCode(admin.id, str(fd, 'code'));
    count = await schedulePushPreview(id, admin.id, plan);
  } catch (err) {
    fail(path, err);
  }
  back(path, `${count} ${count === 1 ? 'venda' : 'vendas'} de exemplo a caminho. A primeira chega em até 1 minuto.`);
}

export async function reopenSellerAction(fd: FormData) {
  const id = str(fd, 'id');
  const path = `${HUB}/sellers/${id}`;
  try {
    await reopenMerchant(id, (await requireAdmin()).id);
  } catch (err) {
    fail(path, err);
  }
  back(path, 'Conta restaurada. O dono já entra com o e-mail e a senha de antes.');
}

export async function manualPayoutsAction(fd: FormData) {
  const path = `${HUB}/saques`;
  const on = str(fd, 'on') === '1';
  try {
    const admin = await requireAdmin();
    if (on) await confirmWithCode(admin.id, str(fd, 'code'));
    await setSetting('manual_payouts', on ? '1' : '0');
    await audit({ actorType: 'admin', actorId: admin.id, action: on ? 'payouts.manual_on' : 'payouts.manual_off' });
  } catch (err) {
    fail(path, err);
  }
  back(path, on ? 'Pedidos de saque liberados para os sellers.' : 'Pedidos de saque pausados.');
}

export async function replyTicketAction(fd: FormData) {
  const id = str(fd, 'id');
  try {
    await adminReply((await requireAdmin()).id, id, str(fd, 'body'));
  } catch (err) {
    redirect(`${HUB}/suporte?id=${encodeURIComponent(id)}&erro=${encodeURIComponent(errorMessage(err))}`);
  }
  redirect(`${HUB}/suporte?id=${encodeURIComponent(id)}`);
}

export async function closeTicketAction(fd: FormData) {
  const id = str(fd, 'id');
  const closed = str(fd, 'closed') === '1';
  try {
    await setTicketClosed((await requireAdmin()).id, id, closed);
  } catch (err) {
    fail(`${HUB}/suporte`, err);
  }
  redirect(closed ? `${HUB}/suporte?ok=${encodeURIComponent('Conversa resolvida.')}` : `${HUB}/suporte?id=${encodeURIComponent(id)}`);
}

/** Quem está na tela de entrada passa a ver o 404, e quem volta depois também. */
export async function blockVisitAction(fd: FormData) {
  let ok = '';
  try {
    const { ip } = await blockVisit((await requireAdmin()).id, str(fd, 'id'));
    ok = ip ? 'Bloqueado. Esta pessoa agora vê a página 404.' : 'Aparelho bloqueado. A internet dele ficou livre porque vocês também entram por ela.';
  } catch (err) {
    fail(`${HUB}/seguranca`, err);
  }
  back(`${HUB}/seguranca`, ok);
}

export async function unblockVisitAction(fd: FormData) {
  try {
    await unblockVisit((await requireAdmin()).id, str(fd, 'id'));
  } catch (err) {
    fail(`${HUB}/seguranca`, err);
  }
  back(`${HUB}/seguranca`, 'Desbloqueado. A tela de entrada volta a abrir para esta pessoa.');
}

export async function endSessionAction(fd: FormData) {
  try {
    await endHubSession((await requireAdmin()).id, str(fd, 'id'));
  } catch (err) {
    fail(`${HUB}/seguranca`, err);
  }
  back(`${HUB}/seguranca`, 'Sessão encerrada.');
}

export async function newBackupCodesAction(fd: FormData) {
  try {
    const admin = await requireAdmin();
    await confirmWithCode(admin.id, str(fd, 'code'));
    await setOneTimeSecret('backup_codes', (await issueBackupCodes(admin.id)).join(' '), HUB);
    await audit({ actorType: 'admin', actorId: admin.id, action: 'admin.backup_codes', target: admin.id });
  } catch (err) {
    fail(`${HUB}/seguranca`, err);
  }
  back(`${HUB}/seguranca`, 'Códigos novos criados. Os antigos não valem mais.');
}

/** Troca de celular: a própria pessoa confirma com um código; o administrador principal pode fazer pela outra. */
export async function resetAppAction(fd: FormData) {
  const path = `${HUB}/seguranca`;
  let self = false;
  try {
    const admin = await requireAdmin();
    const target = str(fd, 'id') || admin.id;
    self = target === admin.id;
    await confirmWithCode(admin.id, str(fd, 'code'));
    await resetApp(admin.id, target);
  } catch (err) {
    fail(path, err);
  }
  if (self) redirect(`${HUB}/entrar?ok=${encodeURIComponent('Entre de novo para ligar o aplicativo no outro celular.')}`);
  back(path, 'Aplicativo desligado. A pessoa liga outro na próxima entrada.');
}

const DONE: Record<WithdrawalAction, string> = { approve: 'Saque aprovado. Envie o Pix e marque como pago.', paid: 'Saque marcado como pago. O seller foi avisado.', reject: 'Saque recusado. O valor voltou para o saldo do seller.' };

export async function reviewWithdrawalAction(fd: FormData) {
  const path = '/login/hub/saques';
  let message: string;
  try {
    const admin = await requireAdmin();
    const op = str(fd, 'op') as WithdrawalAction;
    if (!(op in DONE)) throw new AppError('Ação inválida.');
    if (op === 'reject' && str(fd, 'note').length < 3) throw new AppError('Escreva o motivo da recusa. O seller vê esse texto.');
    await reviewWithdrawal(str(fd, 'id'), op, admin.id, str(fd, 'note').slice(0, 300));
    message = DONE[op];
  } catch (err) {
    fail(path, err);
  }
  back(path, message);
}

export async function setPixRouteAction(fd: FormData) {
  const from = str(fd, 'from');
  const path = from === 'inicio' ? HUB : `${HUB}/${from === 'rotas' ? 'rotas' : 'configuracoes'}`;
  const on = str(fd, 'on') === '1';
  let label = '';
  try {
    const admin = await requireAdmin();
    label = await setPixRouteOn(str(fd, 'route'), on, admin.id);
  } catch (err) {
    fail(path, err);
  }
  back(path, on ? `${label} ligada. Quem tem ela como principal volta a usar a partir de agora.` : `${label} desligada. Os sellers veem que ela está em manutenção.`);
}

/** Cifra os dados sensíveis gravados antes de a chave existir. Repetir não faz mal: só pega o que falta. */
export async function protectDataAction() {
  const path = '/login/hub/configuracoes';
  let message: string;
  try {
    const admin = await requireAdmin();
    const { converted, left } = await protectExisting();
    await audit({ actorType: 'admin', actorId: admin.id, action: 'data.encrypted', details: { converted, left } });
    message = left ? `${converted} dados criptografados. Faltam ${left}: clique de novo.` : `Pronto: ${converted} dados criptografados e nenhum pendente.`;
  } catch (err) {
    fail(path, err);
  }
  back(path, message);
}

export async function saveSettingsAction(fd: FormData) {
  const path = '/login/hub/configuracoes';
  try {
    const admin = await requireAdmin();
    const ttl = Number(str(fd, 'payment_ttl_minutes'));
    if (!Number.isInteger(ttl) || ttl < 5 || ttl > 1440) throw new AppError('Validade do Pix entre 5 e 1440 minutos.');
    const pixKey = str(fd, 'pix_key');
    const name = str(fd, 'platform_name');
    if (name.length < 2 || name.length > 60) throw new AppError('Nome da plataforma inválido.');

    if (pixKey !== (await getSettings()).pixKey) await confirmWithCode(admin.id, str(fd, 'code'));
    await setSetting('platform_name', name);
    await setSetting('pix_key', pixKey);
    await setSetting('payment_ttl_minutes', String(ttl));
    await audit({ actorType: 'admin', actorId: admin.id, action: 'settings.updated' });
  } catch (err) {
    fail(path, err);
  }
  back(path, 'Configurações salvas.');
}
