import { db } from '../db';
import type { PaymentRow } from '../types';

export interface CustomerSummary {
  key: string;
  name: string;
  email: string | null;
  payments: number;
  paidCount: number;
  pendingCount: number;
  refundedCount: number;
  receivedCents: number; // pago e não reembolsado
  refundedCents: number;
  firstSeen: string;
  lastSeen: string;
}

const KEY_SQL = `COALESCE(LOWER(TRIM(customer_email)), TRIM(customer_name))`;

const SUMMARY_SELECT = `
  SELECT ${KEY_SQL} AS customer_key,
         MAX(customer_name) AS name,
         MAX(LOWER(TRIM(customer_email))) AS email,
         COUNT(*) AS payments,
         SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS paid_count,
         SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_count,
         SUM(CASE WHEN status = 'refunded' THEN 1 ELSE 0 END) AS refunded_count,
         COALESCE(SUM(CASE WHEN status = 'paid' THEN amount_cents ELSE 0 END), 0) AS received_cents,
         COALESCE(SUM(CASE WHEN status = 'refunded' THEN amount_cents ELSE 0 END), 0) AS refunded_cents,
         MIN(created_at) AS first_seen,
         MAX(created_at) AS last_seen
  FROM payments WHERE merchant_id = ?`;

type SummaryRow = {
  customer_key: string;
  name: string;
  email: string | null;
  payments: number;
  paid_count: number;
  pending_count: number;
  refunded_count: number;
  received_cents: number;
  refunded_cents: number;
  first_seen: string;
  last_seen: string;
};

function toSummary(r: SummaryRow): CustomerSummary {
  return {
    key: r.customer_key,
    name: r.name,
    email: r.email,
    payments: Number(r.payments),
    paidCount: Number(r.paid_count),
    pendingCount: Number(r.pending_count),
    refundedCount: Number(r.refunded_count),
    receivedCents: Number(r.received_cents),
    refundedCents: Number(r.refunded_cents),
    firstSeen: r.first_seen,
    lastSeen: r.last_seen,
  };
}

/** Clientes são derivados das cobranças: agrupados por e-mail (sem diferenciar maiúsculas) ou pelo nome, se não houver e-mail. */
export async function listCustomers(merchantId: string, opts: { search?: string; limit?: number } = {}): Promise<CustomerSummary[]> {
  const limit = Math.min(Math.max(opts.limit ?? 200, 1), 500);
  const term = (opts.search ?? '').trim().toLowerCase();
  const having = term ? ` HAVING (LOWER(MAX(customer_name)) LIKE ? OR MAX(LOWER(TRIM(customer_email))) LIKE ?)` : '';
  const params: unknown[] = [merchantId];
  if (term) params.push(`%${term}%`, `%${term}%`);
  params.push(limit);
  const rows = await db().all<SummaryRow>(`${SUMMARY_SELECT} GROUP BY ${KEY_SQL}${having} ORDER BY last_seen DESC LIMIT ?`, params);
  return rows.map(toSummary);
}

/** Resumo e histórico completo de um cliente (chave = e-mail em minúsculas, ou nome). */
export async function getCustomer(merchantId: string, key: string) {
  const normalized = key.trim().toLowerCase();
  const isEmail = normalized.includes('@');
  const summaryRow = await db().first<SummaryRow>(
    `${SUMMARY_SELECT} AND ${isEmail ? 'LOWER(TRIM(customer_email)) = ?' : 'customer_email IS NULL AND TRIM(customer_name) = ?'} GROUP BY ${KEY_SQL}`,
    [merchantId, isEmail ? normalized : key.trim()],
  );
  if (!summaryRow) return null;
  const payments = await db().all<PaymentRow>(
    `SELECT * FROM payments WHERE merchant_id = ? AND ${isEmail ? 'LOWER(TRIM(customer_email)) = ?' : 'customer_email IS NULL AND TRIM(customer_name) = ?'}
     ORDER BY created_at DESC LIMIT 200`,
    [merchantId, isEmail ? normalized : key.trim()],
  );
  return { summary: toSummary(summaryRow), payments };
}
