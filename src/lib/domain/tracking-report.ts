import { db } from '../db';
import { AppError, nowIso } from '../util';
import { audit } from './audit';
import type { AdLevel } from './meta-ads';
import type { AdPlatform } from '../utm-codes';

/**
 * Relatórios do rastreamento no formato da UTMify:
 *  - Resumo: faturamento líquido, gastos, ROAS, lucro, ROI, margem, ARPU, imposto, reembolso, vendas por pagamento.
 *  - Tabela de campanhas, conjuntos e anúncios, juntando o gasto do Meta Ads às vendas pelas UTMs (nome|id).
 */

export const PLATFORMS = [
  { id: 'meta', label: 'Meta Ads' },
  { id: 'google', label: 'Google Ads' },
  { id: 'tiktok', label: 'TikTok Ads' },
  { id: 'kwai', label: 'Kwai Ads' },
  { id: 'outros', label: 'Outras origens' },
  { id: 'direto', label: 'Sem UTM (direto)' },
] as const;
export type Platform = (typeof PLATFORMS)[number]['id'];

export function platformOf(source: string | null): Platform {
  if (!source) return 'direto';
  const s = source.trim().toLowerCase();
  if (/^(fb|facebook|ig|instagram|meta|an|msg|messenger)$/.test(s) || s.startsWith('facebook') || s.startsWith('instagram')) return 'meta';
  if (s.includes('google') || s === 'gads' || s.includes('youtube')) return 'google';
  if (s.includes('tiktok') || s === 'tt') return 'tiktok';
  if (s.includes('kwai')) return 'kwai';
  return 'outros';
}

/** Id do objeto do Meta numa UTM "nome|id" (o que vem depois da última barra). */
export function utmId(v: string | null): string | null {
  if (!v || !v.includes('|')) return null;
  const id = v.slice(v.lastIndexOf('|') + 1).trim();
  return /^\d{3,30}$/.test(id) ? id : null;
}
const utmName = (v: string | null) => (v ? (v.includes('|') ? v.slice(0, v.lastIndexOf('|')).trim() || v : v) : 'Sem UTM (direto)');

/**
 * Última visita ao checkout que veio de um anúncio com o código de rastreamento, por plataforma.
 * Só conta quando a campanha traz o ID que a plataforma preenche: link de bio ou macro que não foi trocada não vale.
 */
export async function lastAdVisits(merchantId: string): Promise<Partial<Record<AdPlatform, string>>> {
  const rows = await db().all<{ utm_source: string | null; utm_campaign: string | null; last: string }>(
    `SELECT utm_source, utm_campaign, MAX(created_at) AS last FROM tracking_visits
     WHERE merchant_id = ? AND utm_source IS NOT NULL AND utm_campaign IS NOT NULL
     GROUP BY utm_source, utm_campaign ORDER BY last DESC LIMIT 1000`,
    [merchantId],
  );
  const out: Partial<Record<AdPlatform, string>> = {};
  for (const r of rows) {
    const p = platformOf(r.utm_source);
    if (p === 'direto' || p === 'outros' || out[p]) continue;
    if (utmId(r.utm_campaign) || /^\d{3,30}$/.test(r.utm_campaign ?? '')) out[p] = r.last;
  }
  return out;
}

export type ReportFilter = { merchantId: string; fromDay: string; toDay: string; from: string; to: string; productId?: string; accountId?: string; platform?: Platform | '' };

type SaleRow = {
  id: string;
  status: string;
  method: string;
  amount_cents: number;
  fee_cents: number;
  customer_email: string | null;
  link: string | null;
  utm_source: string | null;
  utm_campaign: string | null;
  utm_medium: string | null;
  utm_content: string | null;
};
type VisitRow = { link: string; utm_source: string | null; utm_campaign: string | null; utm_medium: string | null; utm_content: string | null };

export async function getTaxBps(merchantId: string): Promise<number> {
  return (await db().first<{ tax_bps: number }>('SELECT tax_bps FROM tracking_settings WHERE merchant_id = ?', [merchantId]))?.tax_bps ?? 0;
}

export async function setTaxPercent(merchantId: string, raw: string, actorId: string) {
  const n = Number(raw.replace('%', '').replace(',', '.').trim() || '0');
  if (!Number.isFinite(n) || n < 0 || n > 50) throw new AppError('Informe o imposto em % (de 0 a 50).');
  const bps = Math.round(n * 100);
  await db().run(
    `INSERT INTO tracking_settings (merchant_id, tax_bps, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(merchant_id) DO UPDATE SET tax_bps = excluded.tax_bps, updated_at = excluded.updated_at`,
    [merchantId, bps, nowIso()],
  );
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'tracking.tax_set', target: String(bps) });
}

async function linkSet(productId?: string): Promise<Set<string> | null> {
  if (!productId) return null;
  const rows = await db().all<{ id: string }>('SELECT link_id AS id FROM products WHERE id = ? UNION SELECT link_id AS id FROM product_offers WHERE product_id = ?', [
    productId,
    productId,
  ]);
  return new Set(rows.map((r) => r.id));
}

/** Campanhas de uma conta de anúncio (para filtrar vendas por conta). */
async function accountCampaigns(merchantId: string, accountId?: string): Promise<Set<string> | null> {
  if (!accountId) return null;
  const rows = await db().all<{ object_id: string }>("SELECT object_id FROM meta_ads_objects WHERE merchant_id = ? AND level = 'campaign' AND account_id = ?", [
    merchantId,
    accountId,
  ]);
  return new Set(rows.map((r) => r.object_id));
}

async function loadData(f: ReportFilter) {
  const [links, campaigns, taxBps] = await Promise.all([linkSet(f.productId), accountCampaigns(f.merchantId, f.accountId), getTaxBps(f.merchantId)]);
  const keep = (r: { link: string | null; utm_source: string | null; utm_campaign: string | null }) =>
    (!links || (r.link !== null && links.has(r.link))) &&
    (!f.platform || platformOf(r.utm_source) === f.platform) &&
    (!campaigns || campaigns.has(utmId(r.utm_campaign) ?? ''));
  const sales = (
    await db().all<SaleRow>(
      `SELECT p.id, p.status, p.method, p.amount_cents, p.fee_cents, p.customer_email, p.payment_link_id AS link,
              t.utm_source, t.utm_campaign, t.utm_medium, t.utm_content
       FROM payments p LEFT JOIN payment_tracking t ON t.payment_id = p.id
       WHERE p.merchant_id = ? AND p.created_at >= ? AND p.created_at <= ?`,
      [f.merchantId, f.from, f.to],
    )
  ).filter(keep);
  const visits = (
    await db().all<VisitRow>(
      'SELECT link_id AS link, utm_source, utm_campaign, utm_medium, utm_content FROM tracking_visits WHERE merchant_id = ? AND created_at >= ? AND created_at <= ?',
      [f.merchantId, f.from, f.to],
    )
  ).filter(keep);
  return { sales, visits, taxBps };
}

/** Gasto do período: Meta Ads (conectado) + lançamentos manuais. */
async function spendTotal(f: ReportFilter): Promise<{ meta: number; manual: number }> {
  const wantMeta = !f.platform || f.platform === 'meta';
  const meta = wantMeta
    ? ((
        await db().first<{ s: number | null }>(
          `SELECT SUM(spend_cents) AS s FROM meta_ads_insights WHERE merchant_id = ? AND level = 'campaign' AND day >= ? AND day <= ?${f.accountId ? ' AND account_id = ?' : ''}`,
          [f.merchantId, f.fromDay, f.toDay, ...(f.accountId ? [f.accountId] : [])],
        )
      )?.s ?? 0)
    : 0;
  const manualRows = f.accountId
    ? []
    : await db().all<{ utm_source: string | null; amount_cents: number }>('SELECT utm_source, amount_cents FROM ad_spend WHERE merchant_id = ? AND day >= ? AND day <= ?', [
        f.merchantId,
        f.fromDay,
        f.toDay,
      ]);
  const manual = manualRows.filter((r) => !f.platform || platformOf(r.utm_source) === f.platform).reduce((t, r) => t + r.amount_cents, 0);
  return { meta, manual };
}

export type Summary = {
  grossCents: number;
  netCents: number;
  feesCents: number;
  spendCents: number;
  metaSpendCents: number;
  manualSpendCents: number;
  taxCents: number;
  taxBps: number;
  profitCents: number;
  roas: number | null;
  roi: number | null;
  margin: number | null;
  arpuCents: number | null;
  cpaCents: number | null;
  sales: number;
  pendingCents: number;
  pendingCount: number;
  refundedCents: number;
  refundRate: number | null;
  chargebackRate: number;
  approvalRate: number | null;
  ic: number;
  checkoutConversion: number | null;
  byMethod: { method: string; count: number }[];
  bySource: { platform: Platform; label: string; sales: number; netCents: number }[];
  byDay: { day: string; netCents: number; spendCents: number }[];
};

const ratio = (a: number, b: number) => (b > 0 ? a / b : null);

export async function summaryReport(f: ReportFilter): Promise<Summary> {
  const [{ sales, visits, taxBps }, spend, dayOf, spendDays] = await Promise.all([
    loadData(f),
    spendTotal(f),
    db().all<{ id: string; day: string }>(
      `SELECT id, substr(datetime(paid_at, '-3 hours'), 1, 10) AS day FROM payments WHERE merchant_id = ? AND status = 'paid' AND created_at >= ? AND created_at <= ?`,
      [f.merchantId, f.from, f.to],
    ),
    db().all<{ day: string; s: number }>(
      `SELECT day, SUM(s) AS s FROM (
         SELECT day, spend_cents AS s FROM meta_ads_insights WHERE merchant_id = ? AND level = 'campaign' AND day >= ? AND day <= ?${f.accountId ? ' AND account_id = ?' : ''}
         UNION ALL SELECT day, amount_cents AS s FROM ad_spend WHERE merchant_id = ? AND day >= ? AND day <= ?
       ) GROUP BY day`,
      [f.merchantId, f.fromDay, f.toDay, ...(f.accountId ? [f.accountId] : []), f.merchantId, f.fromDay, f.toDay],
    ),
  ]);
  const paid = sales.filter((s) => s.status === 'paid');
  const refunded = sales.filter((s) => s.status === 'refunded');
  const pending = sales.filter((s) => s.status === 'pending');
  const grossCents = paid.reduce((t, s) => t + s.amount_cents, 0);
  const feesCents = paid.reduce((t, s) => t + s.fee_cents, 0);
  const netCents = grossCents - feesCents;
  const spendCents = spend.meta + spend.manual;
  const taxCents = Math.round((netCents * taxBps) / 10_000);
  const profitCents = netCents - spendCents - taxCents;
  const customers = new Set(paid.map((s) => (s.customer_email ?? s.id).toLowerCase())).size;

  const methods = new Map<string, number>();
  for (const s of paid) methods.set(s.method, (methods.get(s.method) ?? 0) + 1);
  const sources = new Map<Platform, { sales: number; netCents: number }>();
  for (const s of paid) {
    const p = platformOf(s.utm_source);
    const r = sources.get(p) ?? { sales: 0, netCents: 0 };
    r.sales += 1;
    r.netCents += s.amount_cents - s.fee_cents;
    sources.set(p, r);
  }

  // Faturamento líquido e gasto por dia (para o gráfico).
  const paidIds = new Map(paid.map((s) => [s.id, s.amount_cents - s.fee_cents]));
  const days = new Map<string, { netCents: number; spendCents: number }>();
  for (let d = f.fromDay; d <= f.toDay; d = new Date(Date.parse(`${d}T12:00:00Z`) + 86400_000).toISOString().slice(0, 10)) days.set(d, { netCents: 0, spendCents: 0 });
  for (const r of dayOf) {
    const v = paidIds.get(r.id);
    const slot = days.get(r.day);
    if (v !== undefined && slot) slot.netCents += v;
  }
  if (!f.platform || f.platform === 'meta') for (const r of spendDays) if (days.has(r.day)) days.get(r.day)!.spendCents += r.s;

  return {
    grossCents,
    netCents,
    feesCents,
    spendCents,
    metaSpendCents: spend.meta,
    manualSpendCents: spend.manual,
    taxCents,
    taxBps,
    profitCents,
    roas: ratio(netCents, spendCents),
    roi: ratio(profitCents, spendCents),
    margin: ratio(profitCents, netCents),
    arpuCents: customers ? Math.round(netCents / customers) : null,
    cpaCents: paid.length && spendCents ? Math.round(spendCents / paid.length) : null,
    sales: paid.length,
    pendingCents: pending.reduce((t, s) => t + s.amount_cents, 0),
    pendingCount: pending.length,
    refundedCents: refunded.reduce((t, s) => t + s.amount_cents, 0),
    refundRate: ratio(refunded.length, paid.length + refunded.length),
    chargebackRate: 0,
    approvalRate: ratio(paid.length + refunded.length, sales.length),
    ic: visits.length,
    checkoutConversion: visits.length ? Math.min(1, ratio(paid.filter((s) => s.utm_source !== null || s.utm_campaign !== null).length, visits.length) ?? 0) : null,
    byMethod: [...methods.entries()].map(([method, count]) => ({ method, count })).sort((a, b) => b.count - a.count),
    bySource: PLATFORMS.filter((p) => sources.has(p.id)).map((p) => ({ platform: p.id, label: p.label, ...sources.get(p.id)! })),
    byDay: [...days.entries()].map(([day, v]) => ({ day, ...v })),
  };
}

/* ------------------------------------------------------------------ */
/* Campanhas, conjuntos e anúncios                                     */
/* ------------------------------------------------------------------ */

export type AdRow = {
  key: string;
  metaId: string | null;
  name: string;
  accountId: string | null;
  campaignId: string | null;
  adsetId: string | null;
  status: string | null;
  effectiveStatus: string | null;
  dailyBudgetCents: number | null;
  lifetimeBudgetCents: number | null;
  sales: number;
  pending: number;
  netCents: number;
  grossCents: number;
  ic: number;
  spendCents: number;
  impressions: number;
  clicks: number;
  taxCents: number;
  profitCents: number;
};

const UTM_COL: Record<AdLevel, 'utm_campaign' | 'utm_medium' | 'utm_content'> = { campaign: 'utm_campaign', adset: 'utm_medium', ad: 'utm_content' };

export type AdsFilter = ReportFilter & { level: AdLevel; parents?: string[]; search?: string; status?: '' | 'active' | 'paused' };

export async function adsReport(f: AdsFilter): Promise<{ rows: AdRow[]; total: AdRow; connected: boolean }> {
  const { sales, visits, taxBps } = await loadData({ ...f, platform: f.platform || 'meta' });
  const col = UTM_COL[f.level];
  const parentCol = f.level === 'adset' ? 'utm_campaign' : f.level === 'ad' ? 'utm_medium' : null;
  const parents = f.parents?.length ? new Set(f.parents) : null;

  const objects = await db().all<{
    object_id: string;
    account_id: string;
    campaign_id: string | null;
    adset_id: string | null;
    name: string;
    status: string | null;
    effective_status: string | null;
    daily_budget_cents: number | null;
    lifetime_budget_cents: number | null;
  }>(
    `SELECT object_id, account_id, campaign_id, adset_id, name, status, effective_status, daily_budget_cents, lifetime_budget_cents
     FROM meta_ads_objects WHERE merchant_id = ? AND level = ?${f.accountId ? ' AND account_id = ?' : ''}`,
    [f.merchantId, f.level, ...(f.accountId ? [f.accountId] : [])],
  );
  const connected = Boolean(await db().first('SELECT 1 AS x FROM meta_ads_conn WHERE merchant_id = ?', [f.merchantId]));
  const insights = await db().all<{ object_id: string; s: number; i: number; c: number }>(
    `SELECT object_id, SUM(spend_cents) AS s, SUM(impressions) AS i, SUM(clicks) AS c FROM meta_ads_insights
     WHERE merchant_id = ? AND level = ? AND day >= ? AND day <= ?${f.accountId ? ' AND account_id = ?' : ''} GROUP BY object_id`,
    [f.merchantId, f.level, f.fromDay, f.toDay, ...(f.accountId ? [f.accountId] : [])],
  );
  const ins = new Map(insights.map((r) => [r.object_id, r]));

  const map = new Map<string, AdRow>();
  const blank = (key: string, name: string): AdRow => ({
    key,
    metaId: null,
    name,
    accountId: null,
    campaignId: null,
    adsetId: null,
    status: null,
    effectiveStatus: null,
    dailyBudgetCents: null,
    lifetimeBudgetCents: null,
    sales: 0,
    pending: 0,
    netCents: 0,
    grossCents: 0,
    ic: 0,
    spendCents: 0,
    impressions: 0,
    clicks: 0,
    taxCents: 0,
    profitCents: 0,
  });
  for (const o of objects) {
    const r = blank(o.object_id, o.name);
    Object.assign(r, {
      metaId: o.object_id,
      accountId: o.account_id,
      campaignId: o.campaign_id,
      adsetId: o.adset_id,
      status: o.status,
      effectiveStatus: o.effective_status,
      dailyBudgetCents: o.daily_budget_cents,
      lifetimeBudgetCents: o.lifetime_budget_cents,
    });
    const m = ins.get(o.object_id);
    if (m) Object.assign(r, { spendCents: m.s, impressions: m.i, clicks: m.c });
    map.set(r.key, r);
  }
  const rowFor = (v: string | null) => {
    if (!v) return null;
    const id = utmId(v);
    const key = id ?? `utm:${v}`;
    let r = map.get(key);
    if (!r) {
      r = blank(key, utmName(v));
      map.set(key, r);
    }
    return r;
  };
  const parentOk = (rec: Record<string, string | null>, row: AdRow) => {
    if (!parents) return true;
    if (row.metaId) return parents.has((f.level === 'adset' ? row.campaignId : row.adsetId) ?? '');
    const pv = parentCol ? rec[parentCol] : null;
    return parents.has(utmId(pv) ?? `utm:${pv}`);
  };
  for (const s of sales) {
    const r = rowFor(s[col]);
    if (!r || !parentOk(s as unknown as Record<string, string | null>, r)) continue;
    if (s.status === 'paid') {
      r.sales += 1;
      r.grossCents += s.amount_cents;
      r.netCents += s.amount_cents - s.fee_cents;
    } else if (s.status === 'pending') r.pending += 1;
  }
  if (f.level === 'campaign' && !f.accountId) {
    const manual = await db().all<{ utm_source: string | null; utm_campaign: string | null; amount_cents: number }>(
      'SELECT utm_source, utm_campaign, amount_cents FROM ad_spend WHERE merchant_id = ? AND day >= ? AND day <= ?',
      [f.merchantId, f.fromDay, f.toDay],
    );
    for (const m of manual) {
      if (platformOf(m.utm_source) !== (f.platform || 'meta')) continue;
      const r = rowFor(m.utm_campaign);
      if (r) r.spendCents += m.amount_cents;
    }
  }
  for (const v of visits) {
    const r = rowFor(v[col]);
    if (r && parentOk(v as unknown as Record<string, string | null>, r)) r.ic += 1;
  }

  const q = (f.search ?? '').trim().toLowerCase();
  const rows = [...map.values()]
    .filter((r) => !parents || (r.metaId ? parents.has((f.level === 'adset' ? r.campaignId : r.adsetId) ?? '') : r.sales + r.ic + r.pending > 0))
    .filter((r) => !q || r.name.toLowerCase().includes(q))
    .filter((r) => !f.status || (f.status === 'active' ? r.status === 'ACTIVE' : r.status !== null && r.status !== 'ACTIVE'))
    .filter((r) => r.metaId || r.sales || r.ic || r.pending)
    .map((r) => {
      r.taxCents = Math.round((r.netCents * taxBps) / 10_000);
      r.profitCents = r.netCents - r.spendCents - r.taxCents;
      return r;
    })
    .sort((a, b) => b.spendCents - a.spendCents || b.netCents - a.netCents || b.sales - a.sales || a.name.localeCompare(b.name));

  const total = rows.reduce((t, r) => {
    for (const k of ['sales', 'pending', 'netCents', 'grossCents', 'ic', 'spendCents', 'impressions', 'clicks', 'taxCents', 'profitCents'] as const) t[k] += r[k];
    if (r.dailyBudgetCents) t.dailyBudgetCents = (t.dailyBudgetCents ?? 0) + r.dailyBudgetCents;
    return t;
  }, blank('total', `${rows.length} ${f.level === 'campaign' ? 'campanhas' : f.level === 'adset' ? 'conjuntos' : 'anúncios'}`));
  return { rows, total, connected };
}
