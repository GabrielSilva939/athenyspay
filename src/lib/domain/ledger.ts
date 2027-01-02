import { getPixProvider } from '../providers';
import { db } from '../db';
import { seal } from '../vault';
import { AppError, assertAmountCents, newId, nowIso } from '../util';
import { audit } from './audit';
import { emitEvent } from './webhooks';
import { notifyAdmins, notifyMerchantUsers, pushMessages } from './push';
import { getSettings, manualPayoutsOn } from './settings';
import type { MerchantRow, WithdrawalRow } from '../types';
import { assertFullyApproved } from './users';
import { withdrawalFee } from './withdrawal-fee';
import { WITHDRAWAL_FEE_CENTS } from '../pricing';
import { formatBRL } from '../util';

export type LedgerType = 'payment' | 'fee' | 'refund' | 'withdrawal_hold' | 'withdrawal_release' | 'adjustment';

/**
 * Insere um lançamento. A unicidade (type, ref_id) torna a operação idempotente:
 * repetir a mesma ação (ex.: webhook duplicado) não altera o saldo duas vezes.
 */
export async function addLedgerEntry(
  merchantId: string,
  type: LedgerType,
  refId: string,
  amountCents: number,
  description: string,
): Promise<boolean> {
  const result = await db().run(
    `INSERT OR IGNORE INTO ledger_entries (id, merchant_id, type, ref_id, amount_cents, description, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [newId('led'), merchantId, type, refId, amountCents, description, nowIso()],
  );
  return result.changes > 0;
}

export async function getBalanceCents(merchantId: string): Promise<number> {
  const row = await db().first<{ balance: number }>(
    'SELECT COALESCE(SUM(amount_cents), 0) AS balance FROM ledger_entries WHERE merchant_id = ?',
    [merchantId],
  );
  return Number(row?.balance ?? 0);
}

/** Valor já pago que ainda está no prazo de liberação (não pode ser sacado). */
export async function heldCents(merchantId: string): Promise<number> {
  const row = await db().first<{ total: number | null }>(
    `SELECT SUM(pr.net_cents) AS total FROM payment_releases pr
     JOIN payments p ON p.id = pr.payment_id
     WHERE pr.merchant_id = ? AND p.status = 'paid' AND pr.available_at > ?`,
    [merchantId, nowIso()],
  );
  return Number(row?.total ?? 0);
}

/** Saldo que pode ser sacado agora: saldo total menos o que ainda está em prazo de liberação. */
export async function getAvailableBalanceCents(merchantId: string): Promise<number> {
  const [balance, held] = await Promise.all([getBalanceCents(merchantId), heldCents(merchantId)]);
  return balance - held;
}

export async function listLedger(merchantId: string, limit = 50) {
  return db().all<{ id: string; type: string; amount_cents: number; description: string; created_at: string }>(
    `SELECT id, type, amount_cents, description, created_at FROM ledger_entries
     WHERE merchant_id = ? ORDER BY created_at DESC LIMIT ?`,
    [merchantId, limit],
  );
}

/** O seller pode pedir saque agora? Sem envio automático na adquirente, só com a equipe enviando à mão. */
export async function withdrawalsOpen(): Promise<boolean> {
  const provider = getPixProvider();
  return !provider || provider.capabilities.payout || manualPayoutsOn();
}

export async function requestWithdrawal(merchant: MerchantRow, amountCents: number, pixKey: string) {
  assertFullyApproved(merchant);
  if (!(await withdrawalsOpen())) {
    throw new AppError('Os saques estão pausados no momento. O seu saldo continua guardado.', 503, 'provider_unavailable');
  }
  assertAmountCents(amountCents);
  const { withdrawalMinCents } = await getSettings();
  if (amountCents < withdrawalMinCents) {
    throw new AppError(`O saque mínimo é ${formatBRL(withdrawalMinCents)}.`, 400, 'below_minimum');
  }
  const key = pixKey.trim();
  if (!key || key.length > 77) throw new AppError('Informe uma chave Pix válida para o saque.');
  // A taxa de saque (padrão ou da loja) é debitada além do valor solicitado.
  const [{ cents: feeCents }, available] = await Promise.all([withdrawalFee(merchant.id), getAvailableBalanceCents(merchant.id)]);
  const total = amountCents + feeCents;
  const short = () => new AppError(
    `Saldo disponível insuficiente. Este saque debita ${formatBRL(total)} (valor + taxa de ${formatBRL(feeCents)}).`,
    409,
    'insufficient_balance',
  );
  if (total > available) throw short();
  const id = newId('wd');
  const now = nowIso();
  // O valor e a taxa ficam retidos até a análise (rejeição devolve os dois). Um comando só confere o saldo e retém:
  // dois pedidos ao mesmo tempo não passam do que a loja tem.
  const held = await db().run(
    `INSERT INTO ledger_entries (id, merchant_id, type, ref_id, amount_cents, description, created_at)
     SELECT v.id, ?, v.type, v.ref_id, v.cents, v.description, ?
       FROM (SELECT ? AS id, 'withdrawal_hold' AS type, ? AS ref_id, ? AS cents, 'Saque solicitado' AS description
             UNION ALL SELECT ?, 'fee', ?, ?, 'Taxa de saque') v
      WHERE (SELECT COALESCE(SUM(amount_cents), 0) FROM ledger_entries WHERE merchant_id = ?)
          - (SELECT COALESCE(SUM(pr.net_cents), 0) FROM payment_releases pr JOIN payments p ON p.id = pr.payment_id
              WHERE pr.merchant_id = ? AND p.status = 'paid' AND pr.available_at > ?) >= ?`,
    [merchant.id, now, newId('led'), id, -amountCents, newId('led'), `${id}:wfee`, -feeCents, merchant.id, merchant.id, now, total],
  );
  if (held.changes === 0) throw short();
  try {
    await db().run(
      `INSERT INTO withdrawals (id, merchant_id, amount_cents, pix_key, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'requested', ?, ?)`,
      [id, merchant.id, amountCents, seal(key, 'pix_key'), now, now],
    );
  } catch (err) {
    await addLedgerEntry(merchant.id, 'withdrawal_release', id, amountCents, 'Saque não registrado (devolvido)');
    await addLedgerEntry(merchant.id, 'withdrawal_release', `${id}:wfee`, feeCents, 'Taxa de saque devolvida');
    throw err;
  }
  await audit({ merchantId: merchant.id, actorType: 'merchant', action: 'withdrawal.requested', target: id, details: { amountCents, feeCents } });
  await emitEvent(merchant.id, 'withdrawal.updated', { id, status: 'requested', amount_cents: amountCents });
  await notifyMerchantUsers(merchant.id, pushMessages.withdrawalRequested(id, amountCents));
  await notifyAdmins({ title: 'Pedido de saque', body: `${merchant.brand_name}: ${formatBRL(amountCents)}`, url: `/login/hub/saques#${id}`, tag: `saque:${id}` });
  return id;
}

const WITHDRAWAL_TRANSITIONS = {
  approve: { from: ['requested'], to: 'approved' },
  reject: { from: ['requested', 'approved'], to: 'rejected' },
  paid: { from: ['approved'], to: 'paid' },
} as const;

export type WithdrawalAction = keyof typeof WITHDRAWAL_TRANSITIONS;

export async function reviewWithdrawal(
  withdrawalId: string,
  action: WithdrawalAction,
  adminId: string,
  note?: string,
): Promise<void> {
  const w = await db().first<WithdrawalRow>('SELECT * FROM withdrawals WHERE id = ?', [withdrawalId]);
  if (!w) throw new AppError('Saque não encontrado.', 404, 'not_found');
  const t = WITHDRAWAL_TRANSITIONS[action];
  if (!(t.from as readonly string[]).includes(w.status)) {
    throw new AppError('Transição inválida para o status atual do saque.', 409, 'invalid_state');
  }

  // Lançamento de devolução antes da mudança de status: se a operação for repetida, a unicidade impede duplicar.
  if (action === 'reject') {
    await addLedgerEntry(w.merchant_id, 'withdrawal_release', w.id, w.amount_cents, 'Saque rejeitado (devolvido)');
    // Volta o que foi cobrado neste saque, mesmo que a taxa tenha mudado depois.
    const fee = await db().first<{ amount_cents: number }>(`SELECT amount_cents FROM ledger_entries WHERE type = 'fee' AND ref_id = ?`, [`${w.id}:wfee`]);
    await addLedgerEntry(w.merchant_id, 'withdrawal_release', `${w.id}:wfee`, fee ? -fee.amount_cents : WITHDRAWAL_FEE_CENTS, 'Taxa de saque devolvida');
  }

  const result = await db().run(
    'UPDATE withdrawals SET status = ?, review_note = ?, reviewed_at = ?, updated_at = ? WHERE id = ? AND status = ?',
    [t.to, note?.trim() || null, nowIso(), nowIso(), w.id, w.status],
  );
  if (result.changes === 0) throw new AppError('Saque alterado por outra ação. Recarregue a página.', 409, 'conflict');

  await audit({
    merchantId: w.merchant_id,
    actorType: 'admin',
    actorId: adminId,
    action: `withdrawal.${t.to}`,
    target: w.id,
    details: { note: note ?? null },
  });
  await emitEvent(w.merchant_id, 'withdrawal.updated', { id: w.id, status: t.to, amount_cents: w.amount_cents });
  if (t.to === 'approved') await notifyMerchantUsers(w.merchant_id, pushMessages.withdrawalApproved(w.id, w.amount_cents));
  else if (t.to === 'paid') await notifyMerchantUsers(w.merchant_id, pushMessages.withdrawalPaid(w.id, w.amount_cents));
  else if (t.to === 'rejected') await notifyMerchantUsers(w.merchant_id, pushMessages.withdrawalRejected(w.id, w.amount_cents));
}

export type LedgerFilter = {
  merchantId: string;
  type?: LedgerType | '';
  createdFrom?: string;
  createdTo?: string;
  limit?: number;
};

const LEDGER_TYPES: readonly LedgerType[] = ['payment', 'fee', 'refund', 'withdrawal_hold', 'withdrawal_release', 'adjustment'];

/** Extrato filtrável por tipo e período, com totais de entradas e saídas do mesmo recorte. */
export async function ledgerStatement(f: LedgerFilter) {
  const where = ['merchant_id = ?'];
  const params: unknown[] = [f.merchantId];
  if (f.type && (LEDGER_TYPES as readonly string[]).includes(f.type)) {
    where.push('type = ?');
    params.push(f.type);
  }
  if (f.createdFrom) {
    where.push('created_at >= ?');
    params.push(f.createdFrom);
  }
  if (f.createdTo) {
    where.push('created_at <= ?');
    params.push(f.createdTo);
  }
  const clause = where.join(' AND ');
  const limit = Math.min(Math.max(f.limit ?? 100, 1), 300);
  const [rows, totals] = await Promise.all([
    db().all<{ id: string; type: string; ref_id: string; amount_cents: number; description: string; created_at: string }>(
      `SELECT id, type, ref_id, amount_cents, description, created_at FROM ledger_entries WHERE ${clause} ORDER BY created_at DESC LIMIT ${limit}`,
      params,
    ),
    db().first<{ credits: number | null; debits: number | null; count: number }>(
      `SELECT SUM(CASE WHEN amount_cents > 0 THEN amount_cents ELSE 0 END) AS credits,
              SUM(CASE WHEN amount_cents < 0 THEN amount_cents ELSE 0 END) AS debits,
              COUNT(*) AS count
       FROM ledger_entries WHERE ${clause}`,
      params,
    ),
  ]);
  return {
    rows,
    credits: totals?.credits ?? 0,
    debits: totals?.debits ?? 0,
    count: totals?.count ?? 0,
  };
}

/** Previsão: valor líquido de cobranças pendentes que ainda podem ser pagas (aguardam o cliente). */
export async function pendingIncomingCents(merchantId: string): Promise<number> {
  const row = await db().first<{ total: number | null }>(
    `SELECT SUM(amount_cents - fee_cents) AS total FROM payments
     WHERE merchant_id = ? AND status = 'pending' AND expires_at > ?`,
    [merchantId, new Date().toISOString()],
  );
  return row?.total ?? 0;
}
