import { db } from '../db';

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
    db().all<{ status: string; c: number }>('SELECT status, COUNT(*) AS c FROM merchants GROUP BY status'),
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
