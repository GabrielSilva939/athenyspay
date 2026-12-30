import { db } from '../db';
import { nowIso } from '../util';

export const ADMIN_PERIODS = [
  { id: 'hoje', label: 'Hoje' },
  { id: '7', label: '7 dias' },
  { id: '30', label: '30 dias' },
  { id: '90', label: '90 dias' },
  { id: 'tudo', label: 'Tudo' },
] as const;
export type AdminPeriod = (typeof ADMIN_PERIODS)[number]['id'];

export function parsePeriod(value: string | undefined): AdminPeriod {
  return (ADMIN_PERIODS.find((p) => p.id === value)?.id ?? '30') as AdminPeriod;
}

/** Início do período. "Hoje" começa à meia-noite de Brasília (UTC-3, sem horário de verão). */
export function periodStart(period: AdminPeriod, now = Date.now()): string | null {
  if (period === 'tudo') return null;
  if (period === 'hoje') {
    const brt = new Date(now - 3 * 3600_000);
    return new Date(Date.UTC(brt.getUTCFullYear(), brt.getUTCMonth(), brt.getUTCDate(), 3)).toISOString();
  }
  return new Date(now - Number(period) * 86_400_000).toISOString();
}

export interface AdminOverview {
  sellers: { total: number; active: number; inactive: number; pendingReview: number; incomplete: number };
  withdrawalsPending: { count: number; cents: number };
  withdrawalsApproved: { count: number; cents: number };
  period: { billedCents: number; billedCount: number; platformCents: number; pixFeesCents: number; withdrawalFeesCents: number };
}

/**
 * Números da plataforma. Cadastros e saques são o estado atual.
 * Faturado = cobranças pagas no período (reembolsadas ficam de fora).
 * Minha parte = taxas lançadas no período (Pix e saque), que não são devolvidas em reembolso.
 */
export async function getAdminOverview(period: AdminPeriod): Promise<AdminOverview> {
  const since = periodStart(period);
  const now = new Date().toISOString();
  const billedWhere = since ? 'status = ? AND paid_at >= ? AND paid_at <= ?' : 'status = ? AND paid_at <= ?';
  const billedParams = since ? ['paid', since, now] : ['paid', now];
  const feeWhere = since ? "type = 'fee' AND created_at >= ? AND created_at <= ?" : "type = 'fee' AND created_at <= ?";
  const feeParams = since ? [since, now] : [now];

  const [byStatus, billed, fees, wPending, wApproved] = await Promise.all([
    db().all<{ status: string; c: number }>(
      'SELECT m.status, COUNT(*) AS c FROM merchants m LEFT JOIN merchant_controls k ON k.merchant_id = m.id WHERE k.closed_at IS NULL GROUP BY m.status',
    ),
    db().first<{ n: number; gross: number }>(
      `SELECT COUNT(*) AS n, COALESCE(SUM(amount_cents), 0) AS gross FROM payments WHERE ${billedWhere}`,
      billedParams,
    ),
    db().first<{ total: number; wfee: number }>(
      `SELECT COALESCE(SUM(-amount_cents), 0) AS total,
              COALESCE(SUM(CASE WHEN ref_id LIKE '%:wfee' THEN -amount_cents ELSE 0 END), 0) AS wfee
       FROM ledger_entries WHERE ${feeWhere}`,
      feeParams,
    ),
    db().first<{ c: number; s: number }>("SELECT COUNT(*) AS c, COALESCE(SUM(amount_cents), 0) AS s FROM withdrawals WHERE status = 'requested'"),
    db().first<{ c: number; s: number }>("SELECT COUNT(*) AS c, COALESCE(SUM(amount_cents), 0) AS s FROM withdrawals WHERE status = 'approved'"),
  ]);

  const c = Object.fromEntries(byStatus.map((r) => [r.status, Number(r.c)]));
  const total = byStatus.reduce((a, r) => a + Number(r.c), 0);
  const totalFees = Number(fees?.total ?? 0);
  const withdrawalFees = Number(fees?.wfee ?? 0);
  return {
    sellers: {
      total,
      active: c.approved ?? 0,
      inactive: (c.suspended ?? 0) + (c.rejected ?? 0),
      pendingReview: c.under_review ?? 0,
      incomplete: c.incomplete ?? 0,
    },
    withdrawalsPending: { count: Number(wPending?.c ?? 0), cents: Number(wPending?.s ?? 0) },
    withdrawalsApproved: { count: Number(wApproved?.c ?? 0), cents: Number(wApproved?.s ?? 0) },
    period: {
      billedCents: Number(billed?.gross ?? 0),
      billedCount: Number(billed?.n ?? 0),
      platformCents: totalFees,
      pixFeesCents: totalFees - withdrawalFees,
      withdrawalFeesCents: withdrawalFees,
    },
  };
}

export interface HubTotals {
  /** Desde o começo da plataforma. */
  soldCents: number;
  soldCount: number;
  todayCents: number;
  todayCount: number;
  /** Pix pagos entre os que já encerraram, no período. `null` sem nenhum. */
  conversion: number | null;
  /** Soma dos saldos: dinheiro dos sellers que ainda está com a Athenys. */
  owedCents: number;
  /** Conversas de suporte esperando resposta. */
  tickets: number;
  days: { day: string; cents: number; count: number }[];
  acquirers: { provider: string; cents: number; paid: number; total: number }[];
}

/** Números da abertura do painel. O dia é o de Brasília. */
export async function getHubTotals(period: AdminPeriod): Promise<HubTotals> {
  const since = periodStart(period) ?? '';
  const today = periodStart('hoje')!;
  const first = new Date(Date.parse(today) - 29 * 86_400_000).toISOString();
  const ended = `NOT (p.status = 'pending' AND p.expires_at > ?)`;
  const [sold, conv, owed, tickets, days, acquirers] = await Promise.all([
    db().first<{ cents: number; n: number; t_cents: number; t_n: number }>(
      `SELECT COALESCE(SUM(amount_cents), 0) AS cents, COUNT(*) AS n, COALESCE(SUM(CASE WHEN paid_at >= ? THEN amount_cents END), 0) AS t_cents,
              COALESCE(SUM(paid_at >= ?), 0) AS t_n FROM payments WHERE status = 'paid'`,
      [today, today],
    ),
    db().first<{ paid: number | null; total: number }>(`SELECT SUM(p.paid_at IS NOT NULL) AS paid, COUNT(*) AS total FROM payments p WHERE p.created_at >= ? AND ${ended}`, [since, nowIso()]),
    db().first<{ cents: number }>('SELECT COALESCE(SUM(amount_cents), 0) AS cents FROM ledger_entries'),
    db().first<{ n: number }>(`SELECT COUNT(*) AS n FROM support_tickets WHERE status = 'open'`),
    db().all<{ day: string; cents: number; n: number }>(
      `SELECT date(paid_at, '-3 hours') AS day, SUM(amount_cents) AS cents, COUNT(*) AS n FROM payments WHERE status = 'paid' AND paid_at >= ? GROUP BY day`,
      [first],
    ),
    db().all<{ provider: string; cents: number; paid: number; total: number }>(
      `SELECT r.provider, COALESCE(SUM(CASE WHEN p.status = 'paid' THEN p.amount_cents END), 0) AS cents, SUM(p.paid_at IS NOT NULL) AS paid, COUNT(*) AS total
         FROM payment_provider_refs r JOIN payments p ON p.id = r.payment_id WHERE p.created_at >= ? AND ${ended} GROUP BY r.provider`,
      [since, nowIso()],
    ),
  ]);
  const byDay = new Map(days.map((d) => [d.day, d]));
  return {
    soldCents: Number(sold?.cents ?? 0),
    soldCount: Number(sold?.n ?? 0),
    todayCents: Number(sold?.t_cents ?? 0),
    todayCount: Number(sold?.t_n ?? 0),
    conversion: conv?.total ? Number(conv.paid) / Number(conv.total) : null,
    owedCents: Number(owed?.cents ?? 0),
    tickets: Number(tickets?.n ?? 0),
    days: Array.from({ length: 30 }, (_, i) => {
      const day = new Date(Date.parse(first) + i * 86_400_000 - 3 * 3600_000).toISOString().slice(0, 10);
      return { day, cents: Number(byDay.get(day)?.cents ?? 0), count: Number(byDay.get(day)?.n ?? 0) };
    }),
    acquirers,
  };
}

/** Filas do menu: o que espera uma ação da equipe. */
export async function getQueues(): Promise<{ review: number; withdrawals: number; tickets: number }> {
  const r = await db().first<{ review: number; withdrawals: number; tickets: number }>(
    `SELECT (SELECT COUNT(*) FROM merchants WHERE status = 'under_review') AS review,
            (SELECT COUNT(*) FROM withdrawals WHERE status IN ('requested', 'approved')) AS withdrawals,
            (SELECT COUNT(*) FROM support_tickets WHERE status = 'open') AS tickets`,
  );
  return { review: Number(r?.review ?? 0), withdrawals: Number(r?.withdrawals ?? 0), tickets: Number(r?.tickets ?? 0) };
}

export interface SellerFeeRow { id: string; brand_name: string; email: string; status: string; fee_bps: number; fixed_fee_cents: number; sold: number; fees: number }

/** Taxa que está valendo no Pix de cada seller e quanto ela rendeu em 30 dias. */
export async function listSellerFees(q = ''): Promise<SellerFeeRow[]> {
  const term = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  return db().all<SellerFeeRow>(
    `SELECT m.id, m.brand_name, u.email, m.status, COALESCE(t.fee_bps, m.fee_bps) AS fee_bps, COALESCE(t.fixed_fee_cents, m.fixed_fee_cents) AS fixed_fee_cents,
            COALESCE(x.sold, 0) AS sold, COALESCE(x.fees, 0) AS fees
       FROM merchants m JOIN users u ON u.id = m.user_id
       LEFT JOIN merchant_method_terms t ON t.merchant_id = m.id AND t.method = 'pix'
       LEFT JOIN merchant_controls c ON c.merchant_id = m.id
       LEFT JOIN (SELECT merchant_id, SUM(amount_cents) AS sold, SUM(fee_cents) AS fees FROM payments WHERE status = 'paid' AND paid_at >= ? GROUP BY merchant_id) x ON x.merchant_id = m.id
      WHERE c.closed_at IS NULL AND (? = '' OR LOWER(m.brand_name) LIKE LOWER(?) ESCAPE '\\' OR LOWER(u.email) LIKE LOWER(?) ESCAPE '\\')
      ORDER BY sold DESC, m.brand_name LIMIT 300`,
    [periodStart('30'), q, term, term],
  );
}

/** Tamanho do banco, para a tela de segurança. */
export async function databaseTotals(): Promise<{ engine: string; sellers: number; payments: number; entries: number }> {
  const r = await db().first<{ sellers: number; payments: number; entries: number }>(
    'SELECT (SELECT COUNT(*) FROM merchants) AS sellers, (SELECT COUNT(*) FROM payments) AS payments, (SELECT COUNT(*) FROM ledger_entries) AS entries',
  );
  return { engine: process.env.CLOUDFLARE_D1_DATABASE_ID ? 'Cloudflare D1' : 'SQLite (local)', sellers: Number(r?.sellers ?? 0), payments: Number(r?.payments ?? 0), entries: Number(r?.entries ?? 0) };
}
