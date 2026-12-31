import { db } from '../db';
import type { AdminPeriod } from './admin-metrics';
import { boardWindow, PRODUCT_JOIN } from './hub-board';
import { LOW_RATE, type AcquirerHealth } from './pix-route';

/** Números detalhados da primeira página do painel: tudo do período, onde se perde venda e de onde vêm os compradores. */
export interface Numbers {
  created: number; createdCents: number;
  /** Dos Pix gerados no período, quantos já foram pagos. */
  converted: number;
  waiting: number; waitingCents: number;
  expired: number; expiredCents: number;
  paid: number; paidCents: number; biggest: number; feeCents: number; buyers: number;
  /** Tempo médio do Pix gerado até o pagamento, em segundos. */
  seconds: number | null;
  refunded: number; refundedCents: number;
  withdrawn: number; withdrawnCents: number;
  newSellers: number; firstSales: number;
}

async function numbersIn(from: string, to: string): Promise<Numbers> {
  const r = await db().first<Record<keyof Numbers, number | null>>(
    `WITH w AS (SELECT ? AS a, ? AS b)
     SELECT * FROM
      (SELECT COUNT(*) AS created, SUM(amount_cents) AS createdCents, SUM(status = 'paid') AS converted,
              SUM(status = 'pending' AND expires_at > b) AS waiting, SUM(CASE WHEN status = 'pending' AND expires_at > b THEN amount_cents END) AS waitingCents,
              SUM(status = 'expired' OR (status = 'pending' AND expires_at <= b)) AS expired,
              SUM(CASE WHEN status = 'expired' OR (status = 'pending' AND expires_at <= b) THEN amount_cents END) AS expiredCents
         FROM payments, w WHERE created_at >= a AND created_at <= b),
      (SELECT COUNT(*) AS paid, SUM(amount_cents) AS paidCents, MAX(amount_cents) AS biggest, SUM(fee_cents) AS feeCents, COUNT(DISTINCT COALESCE(LOWER(customer_email), id)) AS buyers,
              AVG((julianday(paid_at) - julianday(created_at)) * 86400) AS seconds
         FROM payments, w WHERE status = 'paid' AND paid_at >= a AND paid_at <= b),
      (SELECT COUNT(*) AS refunded, SUM(amount_cents) AS refundedCents FROM payments, w WHERE status = 'refunded' AND refunded_at >= a AND refunded_at <= b),
      (SELECT COUNT(*) AS withdrawn, SUM(amount_cents) AS withdrawnCents FROM withdrawals, w WHERE status = 'paid' AND updated_at >= a AND updated_at <= b),
      (SELECT COUNT(*) AS newSellers FROM merchants, w WHERE created_at >= a AND created_at <= b),
      (SELECT COUNT(*) AS firstSales FROM (SELECT MIN(paid_at) AS at FROM payments WHERE status = 'paid' GROUP BY merchant_id), w WHERE at >= a AND at <= b)`,
    [from, to],
  );
  const n = (k: keyof Numbers) => Number(r?.[k] ?? 0);
  return {
    created: n('created'), createdCents: n('createdCents'), converted: n('converted'), waiting: n('waiting'), waitingCents: n('waitingCents'), expired: n('expired'), expiredCents: n('expiredCents'),
    paid: n('paid'), paidCents: n('paidCents'), biggest: n('biggest'), feeCents: n('feeCents'), buyers: n('buyers'), seconds: r?.seconds == null ? null : Number(r.seconds),
    refunded: n('refunded'), refundedCents: n('refundedCents'), withdrawn: n('withdrawn'), withdrawnCents: n('withdrawnCents'), newSellers: n('newSellers'), firstSales: n('firstSales'),
  };
}

/** Os números do período e os do período anterior, contados até a mesma hora. Em "Tudo" não há anterior. */
export async function getNumbers(period: AdminPeriod, now = Date.now()): Promise<{ now: Numbers; before: Numbers | null }> {
  const { from, shift } = boardWindow(period, now);
  const iso = (t: number) => new Date(t).toISOString();
  const [current, before] = await Promise.all([
    numbersIn(from === null ? '' : iso(from), iso(now)),
    from === null ? null : numbersIn(iso(from - shift), iso(now - shift)),
  ]);
  return { now: current, before };
}

export interface NowSeller { id: string; name: string; sold: number; rate: number | null }

/** Os 5 sellers que mais venderam nas últimas 24 horas. Vazio quando ninguém vendeu. */
export async function topSellersNow(limit = 5, now = Date.now()): Promise<NowSeller[]> {
  const since = new Date(now - 86_400_000).toISOString();
  const rows = await db().all<{ id: string; name: string; sold: number; closed: number; done: number }>(
    `SELECT m.id, m.brand_name AS name, SUM(CASE WHEN p.status = 'paid' AND p.paid_at >= ? THEN p.amount_cents ELSE 0 END) AS sold,
            SUM(p.created_at >= ? AND NOT (p.status = 'pending' AND p.expires_at > ?)) AS closed, SUM(p.created_at >= ? AND p.paid_at IS NOT NULL) AS done
       FROM payments p JOIN merchants m ON m.id = p.merchant_id
      WHERE p.created_at >= ? OR p.paid_at >= ? GROUP BY m.id HAVING sold > 0 ORDER BY sold DESC LIMIT ?`,
    [since, since, new Date(now).toISOString(), since, since, since, limit],
  );
  return rows.map((r) => ({ id: r.id, name: r.name, sold: Number(r.sold), rate: Number(r.closed) ? Number(r.done) / Number(r.closed) : null }));
}

export interface SellerGaps {
  /** Vendiam nos 30 dias anteriores e estão há 7 dias sem vender. */
  stopped: { id: string; name: string; last: string; cents: number }[];
  /** Sellers ativos sem nenhuma venda paga até hoje. */
  neverSold: number;
}

export async function sellerGaps(limit = 3, now = Date.now()): Promise<SellerGaps> {
  const day = (n: number) => new Date(now - n * 86_400_000).toISOString();
  const [stopped, never] = await Promise.all([
    db().all<{ id: string; name: string; last: string; cents: number }>(
      `SELECT m.id, m.brand_name AS name, MAX(p.paid_at) AS last, SUM(p.amount_cents) AS cents
         FROM payments p JOIN merchants m ON m.id = p.merchant_id LEFT JOIN merchant_controls c ON c.merchant_id = m.id
        WHERE p.status = 'paid' AND p.paid_at >= ? AND c.closed_at IS NULL AND m.status NOT IN ('suspended', 'rejected')
        GROUP BY m.id HAVING last < ? ORDER BY cents DESC LIMIT ?`, [day(37), day(7), limit]),
    db().first<{ n: number }>(
      `SELECT COUNT(*) AS n FROM merchants m LEFT JOIN merchant_controls c ON c.merchant_id = m.id
        WHERE c.closed_at IS NULL AND m.status NOT IN ('suspended', 'rejected') AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.merchant_id = m.id AND p.status IN ('paid', 'refunded'))`),
  ]);
  return { stopped: stopped.map((s) => ({ ...s, cents: Number(s.cents) })), neverSold: Number(never?.n ?? 0) };
}

export interface ProductRate { id: string; name: string; seller: string; sellerId: string; closed: number; rate: number; lostCents: number }

/** Conversão de cada produto com pelo menos 10 Pix encerrados no período, do que mais deixou dinheiro para trás. */
export async function productRates(period: AdminPeriod, now = Date.now()): Promise<ProductRate[]> {
  const { from } = boardWindow(period, now);
  const rows = await db().all<{ id: string; name: string; seller: string; seller_id: string; closed: number; paid: number; lost: number | null }>(
    `SELECT d.id, d.name, m.brand_name AS seller, m.id AS seller_id, COUNT(*) AS closed, SUM(p.paid_at IS NOT NULL) AS paid, SUM(CASE WHEN p.paid_at IS NULL THEN p.amount_cents END) AS lost
       FROM payments p ${PRODUCT_JOIN} JOIN merchants m ON m.id = p.merchant_id
      WHERE p.created_at >= ? AND d.id IS NOT NULL AND NOT (p.status = 'pending' AND p.expires_at > ?)
      GROUP BY d.id HAVING closed >= 10 ORDER BY lost DESC LIMIT 60`, [from === null ? '' : new Date(from).toISOString(), new Date(now).toISOString()]);
  return rows.map((r) => ({ id: r.id, name: r.name, seller: r.seller, sellerId: r.seller_id, closed: Number(r.closed), rate: Number(r.paid) / Number(r.closed), lostCents: Number(r.lost ?? 0) }));
}

export type Leak =
  | { kind: 'expired'; count: number; of: number; cents: number }
  | { kind: 'visits'; lost: number; of: number }
  | { kind: 'acquirer'; id: string; name: string; rate: number; total: number }
  | { kind: 'product'; product: ProductRate; average: number }
  | { kind: 'refunds'; count: number; cents: number };

/** O que está tirando venda no período. Só entra o que tem volume para não ser acaso. */
export function findLeaks(n: Numbers, funnel: { visits: number; created: number }, acquirers: AcquirerHealth[], products: ProductRate[]): Leak[] {
  const closed = products.reduce((a, p) => a + p.closed, 0);
  const average = closed ? products.reduce((a, p) => a + p.rate * p.closed, 0) / closed : 0;
  return [
    ...acquirers.filter((a) => a.on && a.rate !== null && a.rate < LOW_RATE && !a.few).map((a): Leak => ({ kind: 'acquirer', id: a.id, name: a.institution, rate: a.rate!, total: a.total })),
    ...(n.expired ? [{ kind: 'expired', count: n.expired, of: n.created, cents: n.expiredCents } as const] : []),
    ...(funnel.visits >= 20 && funnel.created < funnel.visits ? [{ kind: 'visits', lost: funnel.visits - funnel.created, of: funnel.visits } as const] : []),
    ...products.filter((p) => p.rate < average - 0.05).slice(0, 3).map((product): Leak => ({ kind: 'product', product, average })),
    ...(n.refunded ? [{ kind: 'refunds', count: n.refunded, cents: n.refundedCents } as const] : []),
  ];
}

export interface Slice { key: string; visits: number; created: number; paid: number; cents: number }

/** Origem (utm_source) e aparelho de quem abriu o checkout, com os Pix que cada um gerou e pagou. */
export async function buyerSources(period: AdminPeriod, limit = 6, now = Date.now()): Promise<{ sources: Slice[]; devices: Slice[] }> {
  const { from } = boardWindow(period, now);
  const start = from === null ? '' : new Date(from).toISOString();
  const [visits, pays] = await Promise.all([
    db().all<{ source: string; device: string; n: number }>(
      `SELECT COALESCE(LOWER(TRIM(utm_source)), '') AS source, COALESCE(device, '') AS device, COUNT(*) AS n FROM tracking_visits WHERE created_at >= ? GROUP BY 1, 2`, [start]),
    db().all<{ source: string; device: string; n: number; paid: number; cents: number | null }>(
      `SELECT source, device, COUNT(*) AS n, SUM(paid) AS paid, SUM(CASE WHEN paid THEN cents END) AS cents FROM (
         SELECT COALESCE(LOWER(TRIM(t.utm_source)), '') AS source, p.status = 'paid' AS paid, p.amount_cents AS cents,
                COALESCE((SELECT v.device FROM tracking_visits v WHERE v.visitor_id = t.visitor_id AND v.link_id = p.payment_link_id LIMIT 1), '') AS device
           FROM payments p JOIN payment_tracking t ON t.payment_id = p.id WHERE p.created_at >= ?) GROUP BY 1, 2`, [start]),
  ]);
  const group = (by: 'source' | 'device'): Slice[] => {
    const map = new Map<string, Slice>();
    const at = (key: string) => map.get(key) ?? map.set(key, { key, visits: 0, created: 0, paid: 0, cents: 0 }).get(key)!;
    for (const v of visits) at(v[by]).visits += Number(v.n);
    for (const p of pays) { const s = at(p[by]); s.created += Number(p.n); s.paid += Number(p.paid); s.cents += Number(p.cents ?? 0); }
    return [...map.values()].sort((a, b) => b.cents - a.cents || b.visits - a.visits);
  };
  return { sources: group('source').slice(0, limit), devices: group('device') };
}

/** Vendas pagas por dia da semana, de domingo a sábado, no horário de Brasília. */
export async function salesByWeekday(period: AdminPeriod, now = Date.now()): Promise<{ day: number; count: number; cents: number }[]> {
  const { from } = boardWindow(period, now);
  const rows = await db().all<{ d: string; n: number; cents: number }>(
    `SELECT strftime('%w', paid_at, '-3 hours') AS d, COUNT(*) AS n, SUM(amount_cents) AS cents FROM payments WHERE status = 'paid' AND paid_at >= ? AND paid_at <= ? GROUP BY 1`,
    [from === null ? '' : new Date(from).toISOString(), new Date(now).toISOString()]);
  return Array.from({ length: 7 }, (_, day) => {
    const r = rows.find((x) => Number(x.d) === day);
    return { day, count: Number(r?.n ?? 0), cents: Number(r?.cents ?? 0) };
  });
}
