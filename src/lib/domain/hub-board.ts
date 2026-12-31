import { db } from '../db';
import { nowIso } from '../util';
import { periodStart, type AdminPeriod } from './admin-metrics';
import { topicTitle } from './support-tickets';

/**
 * Primeira página do painel da Athenys: curvas do período, quem vende, o que vende e quem espera resposta.
 * Vendas contam pela hora do pagamento, no horário de Brasília. Ganho são as taxas lançadas (Pix e saque).
 */
export const METRICS = ['sales', 'gain', 'created'] as const;
export type Metric = (typeof METRICS)[number];

/** Um ponto da curva. `prev` é o mesmo trecho do período anterior; `null` quando não existe ou ainda não chegou. */
export interface BoardPoint { label: string; title: string; sales: number | null; salesCount: number; gain: number | null; created: number | null; createdCount: number; prev: Record<Metric, number | null> }
export interface BoardTotals { sales: number; salesCount: number; gain: number; created: number; createdCount: number }
export interface BoardSeries { points: BoardPoint[]; now: BoardTotals; before: BoardTotals | null }

const DAY = 86_400_000;
const brt = (t: number) => new Date(t - 3 * 3600_000).toISOString();
const WEEK = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

/** Começo do período e do período anterior. Em 7, 30 e 90 dias a contagem começa à meia-noite do primeiro dia. */
export function boardWindow(period: AdminPeriod, now = Date.now()): { from: number | null; shift: number } {
  const midnight = Date.parse(periodStart('hoje', now)!);
  if (period === 'tudo') return { from: null, shift: 0 };
  if (period === 'hoje') return { from: midnight, shift: DAY };
  return { from: midnight - (Number(period) - 1) * DAY, shift: Number(period) * DAY };
}

type Raw = { kind: 'sales' | 'gain' | 'created'; key: string; before: number; cents: number; n: number };

export async function getBoardSeries(period: AdminPeriod, now = Date.now()): Promise<BoardSeries> {
  const { from, shift } = boardWindow(period, now);
  const format = period === 'hoje' ? '%Y-%m-%dT%H' : from === null ? '%Y-%m' : '%Y-%m-%d';
  const start = from === null ? '' : new Date(from).toISOString();
  const older = from === null ? '' : new Date(from - shift).toISOString();
  const olderEnd = from === null ? '' : new Date(now - shift).toISOString();
  const until = new Date(now).toISOString();
  // O trecho anterior para na mesma hora de agora, para o dia de hoje, que ainda não acabou, comparar com um pedaço igual.
  const part = (kind: Raw['kind'], table: string, at: string, value: string, where: string) =>
    `SELECT '${kind}' AS kind, strftime('${format}', ${at}, '-3 hours') AS key, (${at} < ?) AS before, SUM(${value}) AS cents, COUNT(*) AS n
       FROM ${table} WHERE ${where} AND ((${at} >= ? AND ${at} <= ?) OR (${at} >= ? AND ${at} <= ?)) GROUP BY 2, 3`;
  const args = [start, start, until, older || '9', olderEnd];
  const rows = await db().all<Raw>(
    [
      part('sales', 'payments', 'paid_at', 'amount_cents', "status = 'paid'"),
      part('gain', 'ledger_entries', 'created_at', '-amount_cents', "type = 'fee'"),
      part('created', 'payments', 'created_at', 'amount_cents', '1 = 1'),
    ].join(' UNION ALL '),
    [...args, ...args, ...args],
  );
  const got = new Map(rows.map((r) => [`${r.kind}|${Number(r.before)}|${r.key}`, { cents: Number(r.cents), n: Number(r.n) }]));
  const pick = (kind: Metric, before: 0 | 1, key: string) => got.get(`${kind}|${before}|${key}`) ?? { cents: 0, n: 0 };

  const keys: { key: string; prevKey: string | null; label: string; title: string; future: boolean }[] = [];
  if (period === 'hoje') {
    for (let h = 0; h < 24; h++) {
      const t = from! + h * 3600_000;
      keys.push({ key: brt(t).slice(0, 13), prevKey: brt(t - shift).slice(0, 13), label: `${h}h`, title: `Hoje, ${h}h às ${h + 1}h`, future: t > now });
    }
  } else if (from !== null) {
    for (let t = from; t <= now; t += DAY) {
      const day = brt(t).slice(0, 10);
      const label = day.slice(5).split('-').reverse().join('/');
      keys.push({ key: day, prevKey: brt(t - shift).slice(0, 10), label, title: t + DAY > now ? `Hoje, ${label}` : `${WEEK[new Date(`${day}T12:00:00Z`).getUTCDay()]}, ${label}`, future: false });
    }
  } else {
    const last = brt(now).slice(0, 7);
    let key = rows.map((r) => r.key).sort()[0] ?? last;
    for (let i = 0; i < 120 && key <= last; i++) {
      const label = key.split('-').reverse().join('/');
      keys.push({ key, prevKey: null, label, title: label, future: false });
      const [y, m] = key.split('-').map(Number);
      key = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
    }
  }

  const points = keys.map((k): BoardPoint => {
    const at = (m: Metric) => pick(m, 0, k.key);
    // Ontem depois da hora de agora fica vazio, igual a hoje.
    const old = (m: Metric) => (k.prevKey === null || k.future ? null : pick(m, 1, k.prevKey).cents);
    return {
      label: k.label, title: k.title,
      sales: k.future ? null : at('sales').cents, salesCount: at('sales').n, gain: k.future ? null : at('gain').cents, created: k.future ? null : at('created').cents, createdCount: at('created').n,
      prev: { sales: old('sales'), gain: old('gain'), created: old('created') },
    };
  });
  const sum = (before: 0 | 1): BoardTotals => {
    const of = (kind: Metric) => rows.filter((r) => r.kind === kind && Number(r.before) === before).reduce((a, r) => ({ cents: a.cents + Number(r.cents), n: a.n + Number(r.n) }), { cents: 0, n: 0 });
    const [s, g, c] = [of('sales'), of('gain'), of('created')];
    return { sales: s.cents, salesCount: s.n, gain: g.cents, created: c.cents, createdCount: c.n };
  };
  return { points, now: sum(0), before: from === null ? null : sum(1) };
}

export interface TopSeller {
  id: string; name: string; sold: number; count: number; created: number; gain: number; before: number | null;
  balance: number; feeBps: number; feeFixed: number;
  product: string | null;
  /** Vendas em 12 fatias iguais do período, para o desenho da tendência. */
  trend: number[];
}

/** Produto de uma cobrança: o link do próprio produto ou o de uma oferta dele. */
const PRODUCT_JOIN = `LEFT JOIN product_offers po ON po.link_id = p.payment_link_id LEFT JOIN products d ON d.link_id = p.payment_link_id OR d.id = po.product_id`;

/** Quem mais vende no período, e quanto as vendas renderam para a Athenys. */
export async function getTopSellers(period: AdminPeriod, limit = 6, now = Date.now()): Promise<TopSeller[]> {
  const { from, shift } = boardWindow(period, now);
  const start = from === null ? '' : new Date(from).toISOString();
  const top = await db().all<{ id: string; name: string; sold: number; count: number; gain: number; fee_bps: number; fixed: number }>(
    `SELECT m.id, m.brand_name AS name, SUM(p.amount_cents) AS sold, COUNT(*) AS count, SUM(p.fee_cents) AS gain,
            COALESCE(t.fee_bps, m.fee_bps) AS fee_bps, COALESCE(t.fixed_fee_cents, m.fixed_fee_cents) AS fixed
       FROM payments p JOIN merchants m ON m.id = p.merchant_id LEFT JOIN merchant_method_terms t ON t.merchant_id = m.id AND t.method = 'pix'
      WHERE p.status = 'paid' AND p.paid_at >= ? GROUP BY m.id ORDER BY sold DESC LIMIT ?`, [start, limit]);
  if (!top.length) return [];
  const ids = top.map((t) => t.id);
  const marks = ids.map(() => '?').join(', ');
  const first = from ?? Date.parse((await db().first<{ at: string }>("SELECT MIN(paid_at) AS at FROM payments WHERE status = 'paid'"))?.at ?? nowIso());
  const slice = Math.max(1, (now - first) / 12 / 1000);
  const [created, before, balance, products, trend] = await Promise.all([
    db().all<{ id: string; n: number }>(`SELECT merchant_id AS id, COUNT(*) AS n FROM payments WHERE created_at >= ? AND merchant_id IN (${marks}) GROUP BY 1`, [start, ...ids]),
    from === null ? [] : db().all<{ id: string; cents: number }>(
      `SELECT merchant_id AS id, SUM(amount_cents) AS cents FROM payments WHERE status = 'paid' AND paid_at >= ? AND paid_at <= ? AND merchant_id IN (${marks}) GROUP BY 1`,
      [new Date(from - shift).toISOString(), new Date(now - shift).toISOString(), ...ids]),
    db().all<{ id: string; cents: number }>(`SELECT merchant_id AS id, SUM(amount_cents) AS cents FROM ledger_entries WHERE merchant_id IN (${marks}) GROUP BY 1`, ids),
    db().all<{ id: string; name: string; cents: number }>(
      `SELECT p.merchant_id AS id, d.name, SUM(p.amount_cents) AS cents FROM payments p ${PRODUCT_JOIN}
        WHERE p.status = 'paid' AND p.paid_at >= ? AND d.id IS NOT NULL AND p.merchant_id IN (${marks}) GROUP BY 1, d.id ORDER BY cents DESC`, [start, ...ids]),
    db().all<{ id: string; i: number; cents: number }>(
      `SELECT merchant_id AS id, CAST((CAST(strftime('%s', paid_at) AS REAL) - ?) / ? AS INTEGER) AS i, SUM(amount_cents) AS cents FROM payments
        WHERE status = 'paid' AND paid_at >= ? AND merchant_id IN (${marks}) GROUP BY 1, 2`, [first / 1000, slice, start, ...ids]),
  ]);
  return top.map((t) => ({
    id: t.id, name: t.name, sold: Number(t.sold), count: Number(t.count), gain: Number(t.gain), feeBps: Number(t.fee_bps), feeFixed: Number(t.fixed),
    created: Number(created.find((c) => c.id === t.id)?.n ?? 0),
    before: from === null ? null : Number(before.find((b) => b.id === t.id)?.cents ?? 0),
    balance: Number(balance.find((b) => b.id === t.id)?.cents ?? 0),
    product: products.find((d) => d.id === t.id)?.name ?? null,
    trend: Array.from({ length: 12 }, (_, i) => trend.filter((x) => x.id === t.id && Math.min(11, Math.max(0, Number(x.i))) === i).reduce((s, x) => s + Number(x.cents), 0)),
  }));
}

export interface TopProduct { id: string; name: string; seller: string; sellerId: string; image: string | null; sold: number; count: number; created: number; gain: number; before: number | null }

/** Produtos que mais vendem no período, com as ofertas somadas no produto. */
export async function getTopProducts(period: AdminPeriod, limit = 5, now = Date.now()): Promise<TopProduct[]> {
  const { from, shift } = boardWindow(period, now);
  const start = from === null ? '' : new Date(from).toISOString();
  const top = await db().all<{ id: string; name: string; image_url: string | null; seller: string; seller_id: string; sold: number; count: number; gain: number }>(
    `SELECT d.id, d.name, d.image_url, m.brand_name AS seller, m.id AS seller_id, SUM(p.amount_cents) AS sold, COUNT(*) AS count, SUM(p.fee_cents) AS gain
       FROM payments p ${PRODUCT_JOIN} JOIN merchants m ON m.id = p.merchant_id
      WHERE p.status = 'paid' AND p.paid_at >= ? AND d.id IS NOT NULL GROUP BY d.id ORDER BY sold DESC LIMIT ?`, [start, limit]);
  if (!top.length) return [];
  const ids = top.map((t) => t.id);
  const marks = ids.map(() => '?').join(', ');
  const [created, before] = await Promise.all([
    db().all<{ id: string; n: number }>(`SELECT d.id, COUNT(*) AS n FROM payments p ${PRODUCT_JOIN} WHERE p.created_at >= ? AND d.id IN (${marks}) GROUP BY 1`, [start, ...ids]),
    from === null ? [] : db().all<{ id: string; cents: number }>(
      `SELECT d.id, SUM(p.amount_cents) AS cents FROM payments p ${PRODUCT_JOIN} WHERE p.status = 'paid' AND p.paid_at >= ? AND p.paid_at <= ? AND d.id IN (${marks}) GROUP BY 1`,
      [new Date(from - shift).toISOString(), new Date(now - shift).toISOString(), ...ids]),
  ]);
  return top.map((t) => ({
    id: t.id, name: t.name, seller: t.seller, sellerId: t.seller_id, image: t.image_url, sold: Number(t.sold), count: Number(t.count), gain: Number(t.gain),
    created: Number(created.find((c) => c.id === t.id)?.n ?? 0),
    before: from === null ? null : Number(before.find((b) => b.id === t.id)?.cents ?? 0),
  }));
}

export interface WaitingMessage { id: string; seller: string; topic: string; body: string; at: string }

/** Conversas esperando resposta, com a última mensagem do seller. */
export async function waitingMessages(limit = 4): Promise<WaitingMessage[]> {
  const rows = await db().all<{ id: string; seller: string; topic: string; body: string | null; at: string }>(
    `SELECT t.id, m.brand_name AS seller, t.topic, t.updated_at AS at,
            (SELECT s.body FROM support_messages s WHERE s.ticket_id = t.id AND s.author = 'merchant' ORDER BY s.created_at DESC LIMIT 1) AS body
       FROM support_tickets t JOIN merchants m ON m.id = t.merchant_id WHERE t.status = 'open' ORDER BY t.updated_at DESC LIMIT ?`, [limit]);
  return rows.map((r) => ({ ...r, topic: topicTitle(r.topic), body: (r.body ?? '').slice(0, 220) }));
}

/** Vendas pagas por hora do dia, de 0h a 23h, somando os dias do período. */
export async function salesByHour(period: AdminPeriod, now = Date.now()): Promise<{ hour: number; count: number; cents: number }[]> {
  const { from } = boardWindow(period, now);
  const rows = await db().all<{ h: string; n: number; cents: number }>(
    `SELECT strftime('%H', paid_at, '-3 hours') AS h, COUNT(*) AS n, SUM(amount_cents) AS cents FROM payments WHERE status = 'paid' AND paid_at >= ? GROUP BY 1`,
    [from === null ? '' : new Date(from).toISOString()]);
  return Array.from({ length: 24 }, (_, hour) => {
    const r = rows.find((x) => Number(x.h) === hour);
    return { hour, count: Number(r?.n ?? 0), cents: Number(r?.cents ?? 0) };
  });
}

/** Tudo que a Athenys já ganhou em taxas, e só hoje. */
export async function gainTotals(): Promise<{ all: number; today: number; sellersSelling: number; sellersActive: number }> {
  const r = await db().first<{ total: number; today: number; selling: number; active: number }>(
    `SELECT COALESCE(SUM(-amount_cents), 0) AS total, COALESCE(SUM(CASE WHEN created_at >= ? THEN -amount_cents END), 0) AS today,
            (SELECT COUNT(DISTINCT merchant_id) FROM payments WHERE status = 'paid' AND paid_at >= ?) AS selling,
            (SELECT COUNT(*) FROM merchants m LEFT JOIN merchant_controls c ON c.merchant_id = m.id WHERE c.closed_at IS NULL AND m.status NOT IN ('suspended', 'rejected')) AS active
       FROM ledger_entries WHERE type = 'fee'`, [periodStart('hoje')!, periodStart('30')!]);
  return { all: Number(r?.total ?? 0), today: Number(r?.today ?? 0), sellersSelling: Number(r?.selling ?? 0), sellersActive: Number(r?.active ?? 0) };
}

export interface BeltSeller {
  id: string; name: string; logo: string | null;
  /** Tudo que já vendeu, a mesma conta das placas de conquista. */
  sold: number;
  /** O que pede atenção primeiro: saque, depois mensagem, depois a última venda. */
  last: { kind: 'withdrawal' | 'message' | 'sale'; cents: number; at: string } | null;
}

/** Sellers ativos para a esteira da primeira página, do que mais vendeu para o que menos vendeu. */
export async function beltSellers(limit = 16): Promise<BeltSeller[]> {
  const rows = await db().all<{ id: string; name: string; logo: string | null; sold: number | null; sale_at: string | null; sale: number | null; w_at: string | null; w: number | null; msg_at: string | null }>(
    `SELECT m.id, m.brand_name AS name, m.brand_logo_url AS logo, s.sold, s.sale_at,
            (SELECT amount_cents FROM payments WHERE merchant_id = m.id AND status = 'paid' AND paid_at = s.sale_at LIMIT 1) AS sale,
            w.at AS w_at, w.cents AS w, t.at AS msg_at
       FROM merchants m
       LEFT JOIN merchant_controls c ON c.merchant_id = m.id
       LEFT JOIN (SELECT merchant_id, SUM(amount_cents) AS sold, MAX(paid_at) AS sale_at FROM payments WHERE status = 'paid' GROUP BY 1) s ON s.merchant_id = m.id
       LEFT JOIN (SELECT merchant_id, MAX(created_at) AS at, SUM(amount_cents) AS cents FROM withdrawals WHERE status = 'requested' GROUP BY 1) w ON w.merchant_id = m.id
       LEFT JOIN (SELECT merchant_id, MAX(updated_at) AS at FROM support_tickets WHERE status = 'open' GROUP BY 1) t ON t.merchant_id = m.id
      WHERE c.closed_at IS NULL AND m.status NOT IN ('suspended', 'rejected')
      ORDER BY COALESCE(s.sold, 0) DESC, m.created_at DESC LIMIT ?`, [limit]);
  return rows.map((r) => ({
    id: r.id, name: r.name, logo: r.logo, sold: Number(r.sold ?? 0),
    last: r.w_at ? { kind: 'withdrawal', cents: Number(r.w), at: r.w_at }
      : r.msg_at ? { kind: 'message', cents: 0, at: r.msg_at }
      : r.sale_at ? { kind: 'sale', cents: Number(r.sale), at: r.sale_at } : null,
  }));
}
