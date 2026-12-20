import { db } from '../db';

export const REPORT_PERIODS = [7, 30, 90] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number];

export interface ReportTotals {
  created: number;
  paidCount: number;
  expiredCount: number;
  pendingCount: number;
  grossCents: number; // pagos + reembolsados (valor cobrado)
  refundedCents: number;
  feesCents: number; // taxas registradas em cobranças pagas ou reembolsadas
  netCents: number; // pagos sem reembolso, menos taxas
  avgTicketCents: number;
  conversionPct: number; // pagas / criadas
  withdrawalsPaidCents: number;
}

export interface DailyRow {
  day: string; // AAAA-MM-DD, horário de Brasília
  created: number;
  paid: number;
  grossCents: number;
  feesCents: number;
}

export interface TopMerchant {
  id: string;
  brandName: string;
  paid: number;
  grossCents: number;
  feesCents: number;
}

/**
 * Relatório da plataforma para o período. Datas por criação da cobrança, agrupadas em horário de Brasília.
 */
export async function getPlatformReport(days: ReportPeriod) {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

  const t = await db().first<{
    created: number;
    paid_count: number;
    expired_count: number;
    pending_count: number;
    gross: number;
    refunded: number;
    fees: number;
    paid_fees: number;
    paid_gross: number;
  }>(
    `SELECT COUNT(*) AS created,
            SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS paid_count,
            SUM(CASE WHEN status = 'expired' THEN 1 ELSE 0 END) AS expired_count,
            SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_count,
            COALESCE(SUM(CASE WHEN status IN ('paid','refunded') THEN amount_cents ELSE 0 END), 0) AS gross,
            COALESCE(SUM(CASE WHEN status = 'refunded' THEN amount_cents ELSE 0 END), 0) AS refunded,
            COALESCE(SUM(CASE WHEN status IN ('paid','refunded') THEN fee_cents ELSE 0 END), 0) AS fees,
            COALESCE(SUM(CASE WHEN status = 'paid' THEN fee_cents ELSE 0 END), 0) AS paid_fees,
            COALESCE(SUM(CASE WHEN status = 'paid' THEN amount_cents ELSE 0 END), 0) AS paid_gross
     FROM payments WHERE created_at >= ?`,
    [since],
  );

  const w = await db().first<{ s: number }>(
    "SELECT COALESCE(SUM(amount_cents), 0) AS s FROM withdrawals WHERE status = 'paid' AND created_at >= ?",
    [since],
  );

  const created = Number(t?.created ?? 0);
  const paidCount = Number(t?.paid_count ?? 0);
  const paidGross = Number(t?.paid_gross ?? 0);
  const totals: ReportTotals = {
    created,
    paidCount,
    expiredCount: Number(t?.expired_count ?? 0),
    pendingCount: Number(t?.pending_count ?? 0),
    grossCents: Number(t?.gross ?? 0),
    refundedCents: Number(t?.refunded ?? 0),
    feesCents: Number(t?.fees ?? 0),
    netCents: paidGross - Number(t?.paid_fees ?? 0),
    avgTicketCents: paidCount > 0 ? Math.round(paidGross / paidCount) : 0,
    conversionPct: created > 0 ? Math.round((paidCount / created) * 1000) / 10 : 0,
    withdrawalsPaidCents: Number(w?.s ?? 0),
  };

  const daily = await db().all<{ day: string; created: number; paid: number; gross: number; fees: number }>(
    `SELECT date(created_at, '-3 hours') AS day,
            COUNT(*) AS created,
            SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS paid,
            COALESCE(SUM(CASE WHEN status IN ('paid','refunded') THEN amount_cents ELSE 0 END), 0) AS gross,
            COALESCE(SUM(CASE WHEN status IN ('paid','refunded') THEN fee_cents ELSE 0 END), 0) AS fees
     FROM payments WHERE created_at >= ?
     GROUP BY day ORDER BY day DESC LIMIT 90`,
    [since],
  );

  const top = await db().all<{ id: string; brand_name: string; paid: number; gross: number; fees: number }>(
    `SELECT m.id, m.brand_name,
            SUM(CASE WHEN p.status = 'paid' THEN 1 ELSE 0 END) AS paid,
            COALESCE(SUM(CASE WHEN p.status IN ('paid','refunded') THEN p.amount_cents ELSE 0 END), 0) AS gross,
            COALESCE(SUM(CASE WHEN p.status IN ('paid','refunded') THEN p.fee_cents ELSE 0 END), 0) AS fees
     FROM payments p JOIN merchants m ON m.id = p.merchant_id
     WHERE p.created_at >= ?
     GROUP BY m.id, m.brand_name
     HAVING gross > 0
     ORDER BY gross DESC LIMIT 10`,
    [since],
  );

  return {
    totals,
    daily: daily.map<DailyRow>((r) => ({ day: r.day, created: Number(r.created), paid: Number(r.paid), grossCents: Number(r.gross), feesCents: Number(r.fees) })),
    topMerchants: top.map<TopMerchant>((r) => ({ id: r.id, brandName: r.brand_name, paid: Number(r.paid), grossCents: Number(r.gross), feesCents: Number(r.fees) })),
  };
}
