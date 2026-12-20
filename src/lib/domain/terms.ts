import { db } from '../db';
import { AppError, nowIso } from '../util';
import { audit } from './audit';
import type { MerchantRow } from '../types';
import { PIX_FEE_BPS, PIX_FIXED_FEE_CENTS, RELEASE_DAYS } from '../pricing';

/** Métodos de pagamento. Só o Pix está integrado; os demais aguardam adquirente. */
export const PAYMENT_METHODS = [
  { id: 'pix', label: 'Pix', available: true },
  { id: 'cartao', label: 'Cartão de crédito', available: false },
  { id: 'boleto', label: 'Boleto', available: false },
] as const;
export type PaymentMethodId = (typeof PAYMENT_METHODS)[number]['id'];

export function methodLabel(method: string): string {
  return PAYMENT_METHODS.find((m) => m.id === method)?.label ?? method;
}

export interface MethodTerms {
  method: PaymentMethodId;
  feeBps: number;
  fixedFeeCents: number;
  releaseDays: number;
  source: 'custom' | 'merchant';
}

/**
 * Taxa e prazo que valem para um método. Se a loja não tem configuração própria para o método,
 * usa a taxa padrão da loja e prazo D+0 (liberação imediata).
 */
export async function resolveTerms(merchantId: string, method: PaymentMethodId = 'pix'): Promise<MethodTerms> {
  // Uma só ida ao banco: taxa própria do método (se existir) ou taxa padrão da loja.
  const row = await db().first<{
    custom_fee_bps: number | null; custom_fixed: number | null; custom_release: number | null;
    fee_bps: number | null; fixed_fee_cents: number | null;
  }>(
    `SELECT t.fee_bps AS custom_fee_bps, t.fixed_fee_cents AS custom_fixed, t.release_days AS custom_release,
            m.fee_bps, m.fixed_fee_cents
     FROM merchants m
     LEFT JOIN merchant_method_terms t ON t.merchant_id = m.id AND t.method = ?
     WHERE m.id = ?`,
    [method, merchantId],
  );
  if (row?.custom_fee_bps != null) {
    return {
      method,
      feeBps: row.custom_fee_bps,
      fixedFeeCents: row.custom_fixed as number,
      releaseDays: row.custom_release as number,
      source: 'custom',
    };
  }
  return {
    method,
    feeBps: row?.fee_bps ?? PIX_FEE_BPS,
    fixedFeeCents: row?.fixed_fee_cents ?? PIX_FIXED_FEE_CENTS,
    releaseDays: RELEASE_DAYS,
    source: 'merchant',
  };
}

export async function listTerms(merchantId: string): Promise<MethodTerms[]> {
  return Promise.all(PAYMENT_METHODS.map((m) => resolveTerms(merchantId, m.id)));
}

export type TermsInput = {
  feeBps: number;
  fixedFeeCents: number;
  releaseDays: number;
};

export function validateTerms(input: TermsInput): TermsInput {
  if (!Number.isInteger(input.feeBps) || input.feeBps < 0 || input.feeBps > 2000) {
    throw new AppError('Taxa percentual inválida (0 a 20%).', 400, 'invalid_fee');
  }
  if (!Number.isInteger(input.fixedFeeCents) || input.fixedFeeCents < 0 || input.fixedFeeCents > 10000) {
    throw new AppError('Taxa fixa inválida (R$ 0,00 a R$ 100,00).', 400, 'invalid_fee');
  }
  // Sem retenção de saldo: o prazo de liberação é sempre D+0.
  if (input.releaseDays !== RELEASE_DAYS) {
    throw new AppError('Não há retenção de saldo: a liberação é sempre imediata (D+0).', 400, 'invalid_release');
  }
  return input;
}

/** Grava taxa e prazo de um método para a loja. Vale para cobranças criadas e pagas a partir de agora. */
export async function setMethodTerms(
  merchantId: string,
  method: string,
  input: TermsInput,
  adminId: string,
): Promise<void> {
  const m = PAYMENT_METHODS.find((x) => x.id === method);
  if (!m) throw new AppError('Método de pagamento desconhecido.', 400, 'invalid_method');
  if (!m.available) throw new AppError(`${m.label} ainda não está disponível. Configure depois da integração.`, 409, 'method_unavailable');
  const t = validateTerms(input);
  const merchant = await db().first('SELECT id FROM merchants WHERE id = ?', [merchantId]);
  if (!merchant) throw new AppError('Loja não encontrada.', 404, 'not_found');
  await db().run(
    `INSERT INTO merchant_method_terms (merchant_id, method, fee_bps, fixed_fee_cents, release_days, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(merchant_id, method) DO UPDATE SET fee_bps = excluded.fee_bps,
       fixed_fee_cents = excluded.fixed_fee_cents, release_days = excluded.release_days, updated_at = excluded.updated_at`,
    [merchantId, method, t.feeBps, t.fixedFeeCents, t.releaseDays, nowIso()],
  );
  await audit({
    merchantId,
    actorType: 'admin',
    actorId: adminId,
    action: 'merchant.terms_updated',
    target: method,
    details: t,
  });
}
