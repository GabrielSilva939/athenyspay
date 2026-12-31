import { db } from '../db';
import { phoneWithArea } from '../document';
import { AppError, nowIso } from '../util';
import { audit } from './audit';
import { createPayment, getPaymentForMerchant } from './payments';
import type { MerchantRow, PaymentRow } from '../types';

export type RecoverableRow = PaymentRow & { recovered_payment_id: string | null; recovered_status: string | null };

/** Cobranças vencidas do lojista, com a situação da tentativa de recuperação (se já houve). */
export async function listExpiredPayments(merchantId: string, limit = 100): Promise<RecoverableRow[]> {
  return db().all<RecoverableRow>(
    `SELECT p.*, r.new_payment_id AS recovered_payment_id, n.status AS recovered_status
     FROM payments p
     LEFT JOIN payment_recoveries r ON r.original_payment_id = p.id
     LEFT JOIN payments n ON n.id = r.new_payment_id
     WHERE p.merchant_id = ? AND p.status = 'expired'
     ORDER BY p.expires_at DESC LIMIT ?`,
    [merchantId, Math.min(Math.max(limit, 1), 300)],
  );
}

export async function recoveryStats(merchantId: string) {
  const [row, expired] = await Promise.all([
    db().first<{ attempts: number | null; recovered_paid: number | null; recovered_pending: number | null; recovered_value: number | null }>(
      `SELECT COUNT(*) AS attempts,
              SUM(CASE WHEN n.status = 'paid' THEN 1 ELSE 0 END) AS recovered_paid,
              SUM(CASE WHEN n.status = 'pending' THEN 1 ELSE 0 END) AS recovered_pending,
              SUM(CASE WHEN n.status = 'paid' THEN n.amount_cents ELSE 0 END) AS recovered_value
       FROM payment_recoveries r JOIN payments n ON n.id = r.new_payment_id
       WHERE r.merchant_id = ?`,
      [merchantId],
    ),
    db().first<{ total: number | null; value: number | null }>(
      `SELECT COUNT(*) AS total, SUM(amount_cents) AS value FROM payments p
       WHERE p.merchant_id = ? AND p.status = 'expired'
         AND NOT EXISTS (SELECT 1 FROM payment_recoveries r WHERE r.original_payment_id = p.id)`,
      [merchantId],
    ),
  ]);
  return {
    attempts: row?.attempts ?? 0,
    recoveredPaid: row?.recovered_paid ?? 0,
    recoveredPending: row?.recovered_pending ?? 0,
    recoveredValueCents: row?.recovered_value ?? 0,
    openExpired: expired?.total ?? 0,
    openExpiredValueCents: expired?.value ?? 0,
  };
}

/**
 * Gera uma nova cobrança Pix para o mesmo comprador, valor e link de uma cobrança vencida.
 * Cada cobrança vencida só pode ser recuperada uma vez (chave primária em payment_recoveries).
 */
export async function recoverExpiredPayment(merchant: MerchantRow, originalId: string, actorId: string | null): Promise<PaymentRow> {
  const original = await getPaymentForMerchant(merchant.id, originalId);
  if (!original) throw new AppError('Cobrança não encontrada.', 404, 'not_found');
  if (original.status !== 'expired') throw new AppError('Somente cobranças vencidas podem ser recuperadas.', 409, 'invalid_state');
  const already = await db().first<{ new_payment_id: string }>('SELECT new_payment_id FROM payment_recoveries WHERE original_payment_id = ?', [originalId]);
  if (already) throw new AppError('Esta cobrança já foi recuperada.', 409, 'already_recovered');

  const phone = phoneWithArea(original.metadata && JSON.parse(original.metadata).phone);
  const { payment } = await createPayment(merchant, {
    amountCents: original.amount_cents,
    description: original.description,
    customerName: original.customer_name,
    customerEmail: original.customer_email,
    customerDocument: original.customer_document,
    metadata: { recovered_from: original.id, ...(phone ? { phone } : {}) },
    paymentLinkId: original.payment_link_id,
    keepSale: true,
    actor: { type: 'merchant', id: actorId },
  });

  try {
    await db().run(
      'INSERT INTO payment_recoveries (original_payment_id, merchant_id, new_payment_id, created_at) VALUES (?, ?, ?, ?)',
      [originalId, merchant.id, payment.id, nowIso()],
    );
  } catch {
    throw new AppError('Esta cobrança já foi recuperada.', 409, 'already_recovered');
  }
  await audit({ merchantId: merchant.id, actorType: 'merchant', actorId, action: 'payment.recovered', target: originalId, details: { newPaymentId: payment.id } });
  return payment;
}
