import { db } from '../db';
import { AppError, nowIso } from '../util';
import { audit } from './audit';
import { getSettings, setSetting } from './settings';

const MAX_CENTS = 10_000;

function check(cents: number): number {
  if (!Number.isInteger(cents) || cents < 0 || cents > MAX_CENTS) throw new AppError('A taxa de saque vai de R$ 0,00 a R$ 100,00.', 400, 'invalid_fee');
  return cents;
}

/** Taxa de saque de uma loja: a própria (`own`), se existir, senão a padrão. O saque já pedido fica com a taxa cobrada na hora. */
export async function withdrawalFee(merchantId: string): Promise<{ cents: number; own: boolean; standard: number }> {
  const [row, settings] = await Promise.all([
    db().first<{ fee_cents: number }>('SELECT fee_cents FROM merchant_withdrawal_fees WHERE merchant_id = ?', [merchantId]),
    getSettings(),
  ]);
  return { cents: row?.fee_cents ?? settings.withdrawalFeeCents, own: !!row, standard: settings.withdrawalFeeCents };
}

/** Taxa de todas as lojas que não têm taxa própria. */
export async function setDefaultWithdrawalFee(cents: number, adminId: string): Promise<void> {
  await setSetting('withdrawal_fee_cents', String(check(cents)));
  await audit({ merchantId: null, actorType: 'admin', actorId: adminId, action: 'withdrawal_fee.default_changed', target: 'settings', details: { feeCents: cents } });
}

/** Menor valor que o seller pode pedir. Vale para todas as lojas, já no próximo pedido. */
export async function setWithdrawalMin(cents: number, adminId: string): Promise<void> {
  if (!Number.isInteger(cents) || cents < 100 || cents > 100_000) throw new AppError('O saque mínimo vai de R$ 1,00 a R$ 1.000,00.', 400, 'invalid_minimum');
  await setSetting('withdrawal_min_cents', String(cents));
  await audit({ merchantId: null, actorType: 'admin', actorId: adminId, action: 'withdrawal_min.changed', target: 'settings', details: { minCents: cents } });
}

/** Taxa de uma loja. `null` volta para a padrão. */
export async function setMerchantWithdrawalFee(merchantId: string, cents: number | null, adminId: string): Promise<void> {
  if (!(await db().first('SELECT id FROM merchants WHERE id = ?', [merchantId]))) throw new AppError('Loja não encontrada.', 404, 'not_found');
  if (cents === null) {
    await db().run('DELETE FROM merchant_withdrawal_fees WHERE merchant_id = ?', [merchantId]);
  } else {
    await db().run(
      `INSERT INTO merchant_withdrawal_fees (merchant_id, fee_cents, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(merchant_id) DO UPDATE SET fee_cents = excluded.fee_cents, updated_at = excluded.updated_at`,
      [merchantId, check(cents), nowIso()],
    );
  }
  await audit({ merchantId, actorType: 'admin', actorId: adminId, action: 'withdrawal_fee.merchant_changed', target: merchantId, details: { feeCents: cents } });
}
