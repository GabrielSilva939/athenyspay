import { db } from '../db';
import { AppError, assertAmountCents, newId, nowIso } from '../util';
import { audit } from './audit';
import type { MerchantRow, PaymentLinkRow } from '../types';
import { assertApproved } from './users';

export async function createPaymentLink(merchantId: string, name: string, description: string, amountCents: number, actorId: string) {
  const cleanName = name.trim();
  if (cleanName.length < 2 || cleanName.length > 100) throw new AppError('Nome do link inválido (2 a 100 caracteres).');
  const merchant = await db().first<MerchantRow>('SELECT * FROM merchants WHERE id = ?', [merchantId]);
  if (!merchant) throw new AppError('Loja não encontrada.', 404, 'not_found');
  assertApproved(merchant); // sem aprovação não há link de pagamento
  assertAmountCents(amountCents);
  const id = newId('lnk');
  await db().run(
    'INSERT INTO payment_links (id, merchant_id, name, description, amount_cents, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)',
    [id, merchantId, cleanName, description.trim().slice(0, 300) || null, amountCents, nowIso()],
  );
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'payment_link.created', target: id });
  return id;
}

export async function listPaymentLinks(merchantId: string): Promise<PaymentLinkRow[]> {
  return db().all<PaymentLinkRow>('SELECT * FROM payment_links WHERE merchant_id = ? ORDER BY created_at DESC', [merchantId]);
}

export async function getActivePaymentLink(id: string): Promise<PaymentLinkRow | undefined> {
  return db().first<PaymentLinkRow>('SELECT * FROM payment_links WHERE id = ? AND active = 1', [id]);
}

export async function setPaymentLinkActive(merchantId: string, id: string, active: boolean, actorId: string) {
  const result = await db().run('UPDATE payment_links SET active = ? WHERE id = ? AND merchant_id = ?', [
    active ? 1 : 0,
    id,
    merchantId,
  ]);
  if (result.changes === 0) throw new AppError('Link não encontrado.', 404, 'not_found');
  await audit({ merchantId, actorType: 'merchant', actorId, action: active ? 'payment_link.activated' : 'payment_link.deactivated', target: id });
}
