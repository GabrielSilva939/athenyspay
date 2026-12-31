'use server';

import { redirect } from 'next/navigation';
import { requireMerchant, requirePermission } from '@/lib/auth';
import { errorMessage, parseBRL } from '@/lib/util';
import { connectMeta, disconnectMeta, getMetaConn, setMetaAccounts, setMetaBudget, setMetaStatus, syncMeta } from '@/lib/domain/meta-ads';
import { setTaxPercent } from '@/lib/domain/tracking-report';
import { addAdSpend, removeAdSpend, saveCapiConfig } from '@/lib/domain/tracking';

const PATH = '/dashboard/rastreamento';
const str = (fd: FormData, key: string) => String(fd.get(key) ?? '').trim();
const go = (aba: string, key: 'ok' | 'erro', msg: string): never => redirect(`${PATH}?aba=${aba}&${key}=${encodeURIComponent(msg)}`);

export async function addSpendAction(fd: FormData) {
  try {
    const { merchant, user } = await requirePermission('links.manage');
    await addAdSpend(merchant.id, { day: str(fd, 'day'), source: str(fd, 'source'), campaign: str(fd, 'campaign'), amount: str(fd, 'amount') }, user.id);
  } catch (err) {
    go('despesas', 'erro', errorMessage(err));
  }
  go('despesas', 'ok', 'Gasto lançado. O lucro e o ROAS já consideram esse valor.');
}

export async function removeSpendAction(fd: FormData) {
  try {
    const { merchant, user } = await requirePermission('links.manage');
    await removeAdSpend(merchant.id, str(fd, 'id'), user.id);
  } catch (err) {
    go('despesas', 'erro', errorMessage(err));
  }
  go('despesas', 'ok', 'Lançamento removido.');
}

export async function saveCapiAction(fd: FormData) {
  try {
    const { merchant, user } = await requirePermission('settings.manage');
    await saveCapiConfig(
      merchant.id,
      { pixelId: str(fd, 'pixel_id'), accessToken: str(fd, 'access_token'), testEventCode: str(fd, 'test_event_code'), active: fd.get('active') === 'on' },
      user.id,
    );
  } catch (err) {
    go('configurar', 'erro', errorMessage(err));
  }
  go('configurar', 'ok', 'Pixel salvo. Cada venda paga será enviada para a Meta pelo servidor.');
}

const safeBack = (fd: FormData) => {
  const b = str(fd, 'back');
  return b.startsWith('/dashboard/rastreamento') ? b : PATH;
};
const goBack = (back: string, key: 'ok' | 'erro', msg: string): never =>
  redirect(`${back}${back.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(msg)}`);

/** Atualização sozinha da página aberta. O erro fica salvo na conexão e aparece na própria página. */
export async function autoSyncMetaAction(from: string, to: string): Promise<void> {
  const { merchant } = await requireMerchant();
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const conn = await getMetaConn(merchant.id);
  if (!conn || !day.test(from) || !day.test(to) || (conn.last_sync_at && Date.now() - Date.parse(conn.last_sync_at) < 15 * 60_000)) return;
  await syncMeta(merchant.id, from, to);
}

export async function syncMetaAction(fd: FormData) {
  const back = safeBack(fd);
  let res: { ok: boolean; error?: string } = { ok: false };
  try {
    const { merchant } = await requirePermission('links.manage');
    const from = str(fd, 'from');
    const to = str(fd, 'to');
    const day = /^\d{4}-\d{2}-\d{2}$/;
    if (!day.test(from) || !day.test(to)) throw new Error('período inválido');
    res = await syncMeta(merchant.id, from, to);
  } catch (err) {
    goBack(back, 'erro', errorMessage(err));
  }
  if (!res.ok && res.error !== 'not_connected') goBack(back, 'erro', res.error ?? 'Falha ao atualizar.');
  redirect(back);
}

export async function connectMetaAction(fd: FormData) {
  let n = 0;
  try {
    const { merchant, user } = await requirePermission('settings.manage');
    n = (await connectMeta(merchant.id, str(fd, 'token'), user.id)).length;
    const today = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
    const from = new Date(Date.parse(`${today}T12:00:00Z`) - 29 * 86400_000).toISOString().slice(0, 10);
    await syncMeta(merchant.id, from, today);
  } catch (err) {
    go('configurar', 'erro', errorMessage(err));
  }
  go('configurar', 'ok', `Meta Ads conectado: ${n} conta${n > 1 ? 's' : ''} de anúncio encontrada${n > 1 ? 's' : ''}.`);
}

export async function metaAccountsAction(fd: FormData) {
  try {
    const { merchant, user } = await requirePermission('settings.manage');
    await setMetaAccounts(merchant.id, fd.getAll('accounts').map(String), user.id);
  } catch (err) {
    go('configurar', 'erro', errorMessage(err));
  }
  go('configurar', 'ok', 'Contas atualizadas. Clique em Atualizar no painel para puxar os números.');
}

export async function disconnectMetaAction() {
  try {
    const { merchant, user } = await requirePermission('settings.manage');
    await disconnectMeta(merchant.id, user.id);
  } catch (err) {
    go('configurar', 'erro', errorMessage(err));
  }
  go('configurar', 'ok', 'Meta Ads desconectado.');
}

const LEVELS_OK = ['campaign', 'adset', 'ad'] as const;

export async function metaStatusAction(fd: FormData) {
  const back = safeBack(fd);
  const active = str(fd, 'active') === '1';
  try {
    const { merchant, user } = await requirePermission('links.manage');
    const level = LEVELS_OK.find((l) => l === str(fd, 'level'));
    if (!level) throw new Error('nível inválido');
    await setMetaStatus(merchant.id, level, str(fd, 'id'), active, user.id);
  } catch (err) {
    goBack(back, 'erro', errorMessage(err));
  }
  goBack(back, 'ok', active ? 'Ativado na Meta.' : 'Pausado na Meta.');
}

export async function metaBudgetAction(fd: FormData) {
  const back = safeBack(fd);
  try {
    const { merchant, user } = await requirePermission('links.manage');
    const level = (['campaign', 'adset'] as const).find((l) => l === str(fd, 'level'));
    if (!level) throw new Error('nível inválido');
    await setMetaBudget(merchant.id, level, str(fd, 'id'), parseBRL(str(fd, 'budget')), user.id);
  } catch (err) {
    goBack(back, 'erro', errorMessage(err));
  }
  goBack(back, 'ok', 'Orçamento atualizado na Meta.');
}

export async function setTaxAction(fd: FormData) {
  try {
    const { merchant, user } = await requirePermission('settings.manage');
    await setTaxPercent(merchant.id, str(fd, 'tax'), user.id);
  } catch (err) {
    go('despesas', 'erro', errorMessage(err));
  }
  go('despesas', 'ok', 'Imposto salvo. O lucro já desconta esse valor.');
}
