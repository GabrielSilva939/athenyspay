import { db } from '../db';
import { seal } from '../vault';
import { AppError, nowIso } from '../util';
import { audit } from './audit';
import { META_GRAPH_VERSION } from './tracking';

/**
 * Conexão com o Meta Ads pela Marketing API, usando um token do próprio lojista
 * (usuário do sistema no Gerenciador de Negócios, com ads_read e ads_management).
 * Puxa contas, campanhas, conjuntos e anúncios (status e orçamento) e o gasto diário,
 * e permite ligar/pausar e mudar o orçamento sem abrir o Gerenciador.
 */

export type AdLevel = 'campaign' | 'adset' | 'ad';
export type AdAccount = { id: string; name: string; currency: string; selected: boolean };
export type MetaConn = { access_token: string; accounts: string; last_sync_at: string | null; last_error: string | null; updated_at: string };

const GRAPH = `https://graph.facebook.com/${META_GRAPH_VERSION}`;
const TOKEN_RE = /^[A-Za-z0-9_-]{30,600}$/;

async function graph<T>(path: string, token: string, init?: { method?: 'GET' | 'POST'; params?: Record<string, string> }): Promise<T> {
  const method = init?.method ?? 'GET';
  const url = new URL(path.startsWith('https://') ? path : `${GRAPH}/${path.replace(/^\//, '')}`);
  if (!url.hostname.endsWith('facebook.com')) throw new AppError('Endereço da Meta inválido.');
  const body = new URLSearchParams(init?.params ?? {});
  if (method === 'GET') {
    for (const [k, v] of body) url.searchParams.set(k, v);
    url.searchParams.set('access_token', token);
  } else body.set('access_token', token);
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      body: method === 'POST' ? body : undefined,
      headers: method === 'POST' ? { 'content-type': 'application/x-www-form-urlencoded' } : undefined,
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new AppError('Não foi possível falar com a Meta agora. Tente de novo em instantes.', 502, 'meta_unreachable');
  }
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number } } & T;
  if (!res.ok || json.error) {
    const code = json.error?.code;
    const msg =
      code === 190
        ? 'O token do Meta Ads expirou ou foi revogado. Gere um novo e conecte de novo.'
        : code === 200 || code === 10
          ? 'O token não tem permissão para isso. Gere o token com ads_read e ads_management.'
          : `A Meta recusou: ${(json.error?.message ?? `HTTP ${res.status}`).slice(0, 200)}`;
    throw new AppError(msg, 400, 'meta_error');
  }
  return json;
}

/** Lê todas as páginas de uma lista da Graph API (no máximo 20 páginas). */
async function graphAll<T>(path: string, token: string, params: Record<string, string>): Promise<T[]> {
  const out: T[] = [];
  let page = await graph<{ data: T[]; paging?: { next?: string } }>(path, token, { params });
  for (let i = 0; i < 20; i++) {
    out.push(...(page.data ?? []));
    if (!page.paging?.next) break;
    page = await graph<{ data: T[]; paging?: { next?: string } }>(page.paging.next, token);
  }
  return out;
}

export async function getMetaConn(merchantId: string): Promise<MetaConn | undefined> {
  return db().first<MetaConn>('SELECT access_token, accounts, last_sync_at, last_error, updated_at FROM meta_ads_conn WHERE merchant_id = ?', [merchantId]);
}

export function connAccounts(conn: MetaConn | undefined): AdAccount[] {
  if (!conn) return [];
  try {
    return JSON.parse(conn.accounts) as AdAccount[];
  } catch {
    return [];
  }
}

/** Valida o token, lista as contas de anúncio e salva a conexão (todas as contas ativas ficam marcadas). */
export async function connectMeta(merchantId: string, token: string, actorId: string): Promise<AdAccount[]> {
  const t = token.trim();
  if (!TOKEN_RE.test(t)) throw new AppError('Cole o token de acesso do Meta Ads (começa com EAA).');
  const list = await graphAll<{ id: string; name: string; currency: string; account_status: number }>('me/adaccounts', t, {
    fields: 'id,name,currency,account_status',
    limit: '200',
  });
  if (!list.length) throw new AppError('Esse token não enxerga nenhuma conta de anúncio. Dê acesso às contas no Gerenciador de Negócios.');
  const accounts: AdAccount[] = list.map((a) => ({ id: a.id, name: a.name, currency: a.currency, selected: a.account_status === 1 }));
  await db().run(
    `INSERT INTO meta_ads_conn (merchant_id, access_token, accounts, last_sync_at, last_error, updated_at) VALUES (?, ?, ?, NULL, NULL, ?)
     ON CONFLICT(merchant_id) DO UPDATE SET access_token = excluded.access_token, accounts = excluded.accounts, last_error = NULL, updated_at = excluded.updated_at`,
    [merchantId, seal(t, 'access_token'), JSON.stringify(accounts), nowIso()],
  );
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'tracking.meta_connected', target: String(accounts.length) });
  return accounts;
}

export async function setMetaAccounts(merchantId: string, selectedIds: string[], actorId: string) {
  const conn = await getMetaConn(merchantId);
  if (!conn) throw new AppError('Conecte o Meta Ads primeiro.');
  const accounts = connAccounts(conn).map((a) => ({ ...a, selected: selectedIds.includes(a.id) }));
  await db().run('UPDATE meta_ads_conn SET accounts = ?, updated_at = ? WHERE merchant_id = ?', [JSON.stringify(accounts), nowIso(), merchantId]);
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'tracking.meta_accounts', target: selectedIds.join(',').slice(0, 200) });
}

export async function disconnectMeta(merchantId: string, actorId: string) {
  await db().run('DELETE FROM meta_ads_conn WHERE merchant_id = ?', [merchantId]);
  await db().run('DELETE FROM meta_ads_objects WHERE merchant_id = ?', [merchantId]);
  await db().run('DELETE FROM meta_ads_insights WHERE merchant_id = ?', [merchantId]);
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'tracking.meta_disconnected', target: merchantId });
}

const cents = (v: string | number | undefined | null) => (v === undefined || v === null || v === '' ? null : Math.round(Number(v)));
const spendCents = (v: string | undefined) => Math.round(Number(v ?? 0) * 100);

type RawObject = { id: string; name: string; status?: string; effective_status?: string; daily_budget?: string; lifetime_budget?: string; campaign_id?: string; adset_id?: string };
type RawInsight = { campaign_id?: string; adset_id?: string; ad_id?: string; date_start: string; spend?: string; impressions?: string; clicks?: string };

const LEVELS: AdLevel[] = ['campaign', 'adset', 'ad'];
const OBJECT_FIELDS: Record<AdLevel, string> = {
  campaign: 'id,name,status,effective_status,daily_budget,lifetime_budget',
  adset: 'id,name,campaign_id,status,effective_status,daily_budget,lifetime_budget',
  ad: 'id,name,campaign_id,adset_id,status,effective_status',
};

/**
 * Grava muitas linhas numa consulta só. Em produção cada consulta ao D1 é uma chamada HTTP:
 * linha por linha, uma conta com alguns anúncios já passaria do tempo limite da função.
 */
async function saveRows(sql: string, fixed: unknown[], rows: unknown[][]): Promise<void> {
  const SIZE = 1000;
  for (let i = 0; i < rows.length; i += SIZE) await db().run(sql, [...fixed, JSON.stringify(rows.slice(i, i + SIZE))]);
}

async function syncAccount(merchantId: string, token: string, acc: AdAccount, fromDay: string, toDay: string): Promise<void> {
  const [objects, insights] = await Promise.all([
    Promise.all(LEVELS.map((level) => graphAll<RawObject>(`${acc.id}/${level}s`, token, { fields: OBJECT_FIELDS[level], limit: '500' }))),
    Promise.all(
      LEVELS.map((level) =>
        graphAll<RawInsight>(`${acc.id}/insights`, token, {
          level,
          fields: `${level}_id,spend,impressions,clicks`,
          time_range: JSON.stringify({ since: fromDay, until: toDay }),
          time_increment: '1',
          limit: '500',
        }),
      ),
    ),
  ]);

  const objectRows = LEVELS.flatMap((level, n) =>
    objects[n].map((o) => [
      level,
      o.id,
      level === 'campaign' ? o.id : (o.campaign_id ?? null),
      level === 'ad' ? (o.adset_id ?? null) : level === 'adset' ? o.id : null,
      (o.name ?? '').slice(0, 300),
      o.status ?? null,
      o.effective_status ?? null,
      cents(o.daily_budget),
      cents(o.lifetime_budget),
    ]),
  );
  await saveRows(
    `INSERT INTO meta_ads_objects (merchant_id, account_id, updated_at, level, object_id, campaign_id, adset_id, name, status, effective_status, daily_budget_cents, lifetime_budget_cents)
     SELECT ?, ?, ?, json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'), json_extract(value, '$[4]'),
            json_extract(value, '$[5]'), json_extract(value, '$[6]'), json_extract(value, '$[7]'), json_extract(value, '$[8]')
       FROM json_each(?) WHERE true
     ON CONFLICT(merchant_id, level, object_id) DO UPDATE SET account_id = excluded.account_id, campaign_id = excluded.campaign_id,
       adset_id = excluded.adset_id, name = excluded.name, status = excluded.status, effective_status = excluded.effective_status,
       daily_budget_cents = excluded.daily_budget_cents, lifetime_budget_cents = excluded.lifetime_budget_cents, updated_at = excluded.updated_at`,
    [merchantId, acc.id, nowIso()],
    objectRows,
  );

  const insightRows = LEVELS.flatMap((level, n) =>
    insights[n].flatMap((r) => {
      const id = level === 'campaign' ? r.campaign_id : level === 'adset' ? r.adset_id : r.ad_id;
      return id ? [[level, id, r.date_start, spendCents(r.spend), Number(r.impressions ?? 0), Number(r.clicks ?? 0)]] : [];
    }),
  );
  await db().run('DELETE FROM meta_ads_insights WHERE merchant_id = ? AND account_id = ? AND day >= ? AND day <= ?', [merchantId, acc.id, fromDay, toDay]);
  await saveRows(
    `INSERT INTO meta_ads_insights (merchant_id, account_id, level, object_id, day, spend_cents, impressions, clicks)
     SELECT ?, ?, json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'), json_extract(value, '$[4]'), json_extract(value, '$[5]')
       FROM json_each(?) WHERE true
     ON CONFLICT(merchant_id, level, object_id, day) DO UPDATE SET spend_cents = excluded.spend_cents, impressions = excluded.impressions, clicks = excluded.clicks`,
    [merchantId, acc.id],
    insightRows,
  );
}

/** Puxa da Meta os objetos e o gasto diário das contas marcadas, do dia `fromDay` até `toDay`. */
export async function syncMeta(merchantId: string, fromDay: string, toDay: string): Promise<{ ok: boolean; error?: string }> {
  const conn = await getMetaConn(merchantId);
  if (!conn) return { ok: false, error: 'not_connected' };
  const accounts = connAccounts(conn).filter((a) => a.selected);
  try {
    for (const acc of accounts) await syncAccount(merchantId, conn.access_token, acc, fromDay, toDay);
    await db().run('UPDATE meta_ads_conn SET last_sync_at = ?, last_error = NULL WHERE merchant_id = ?', [nowIso(), merchantId]);
    return { ok: true };
  } catch (err) {
    const msg = err instanceof AppError ? err.message : 'Falha ao atualizar com a Meta.';
    await db().run('UPDATE meta_ads_conn SET last_error = ? WHERE merchant_id = ?', [msg, merchantId]);
    return { ok: false, error: msg };
  }
}

async function ownObject(merchantId: string, level: AdLevel, id: string) {
  const o = await db().first<{ object_id: string; name: string }>('SELECT object_id, name FROM meta_ads_objects WHERE merchant_id = ? AND level = ? AND object_id = ?', [
    merchantId,
    level,
    id,
  ]);
  if (!o) throw new AppError('Não encontrei esse item no seu Meta Ads. Clique em Atualizar.', 404, 'not_found');
  return o;
}

/** Liga ou pausa uma campanha, conjunto ou anúncio direto na Meta. */
export async function setMetaStatus(merchantId: string, level: AdLevel, id: string, active: boolean, actorId: string) {
  const conn = await getMetaConn(merchantId);
  if (!conn) throw new AppError('Conecte o Meta Ads primeiro.');
  await ownObject(merchantId, level, id);
  const status = active ? 'ACTIVE' : 'PAUSED';
  await graph(id, conn.access_token, { method: 'POST', params: { status } });
  await db().run('UPDATE meta_ads_objects SET status = ?, effective_status = ?, updated_at = ? WHERE merchant_id = ? AND level = ? AND object_id = ?', [
    status,
    status,
    nowIso(),
    merchantId,
    level,
    id,
  ]);
  await audit({ merchantId, actorType: 'merchant', actorId, action: `tracking.meta_${active ? 'activate' : 'pause'}`, target: id });
}

/** Muda o orçamento diário de uma campanha ou conjunto direto na Meta. */
export async function setMetaBudget(merchantId: string, level: 'campaign' | 'adset', id: string, dailyCents: number, actorId: string) {
  const conn = await getMetaConn(merchantId);
  if (!conn) throw new AppError('Conecte o Meta Ads primeiro.');
  if (!Number.isInteger(dailyCents) || dailyCents < 100 || dailyCents > 100_000_000) throw new AppError('Informe um orçamento diário válido.');
  await ownObject(merchantId, level, id);
  await graph(id, conn.access_token, { method: 'POST', params: { daily_budget: String(dailyCents) } });
  await db().run('UPDATE meta_ads_objects SET daily_budget_cents = ?, updated_at = ? WHERE merchant_id = ? AND level = ? AND object_id = ?', [
    dailyCents,
    nowIso(),
    merchantId,
    level,
    id,
  ]);
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'tracking.meta_budget', target: `${id}:${dailyCents}` });
}
