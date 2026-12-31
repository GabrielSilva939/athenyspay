import { db } from '../db';
import { seal } from '../vault';
import { AppError, hashPassword, isValidEmail, newId, nowIso, verifyPassword } from '../util';
import { audit } from './audit';
import { grantToNewAccount } from './pix-route';
import { getSettings } from './settings';
import { assertDocumentFor } from './profile';
import type { MerchantRow, UserRow } from '../types';

const MAX_ATTEMPTS = 8;
const WINDOW_MINUTES = 15;

/** Login com limite de tentativas por e-mail (proteção contra força bruta). */
export async function loginUser(rawEmail: string, password: string): Promise<UserRow> {
  const email = rawEmail.trim().toLowerCase();
  const since = new Date(Date.now() - WINDOW_MINUTES * 60_000).toISOString();
  const recent = await db().first<{ c: number }>(
    'SELECT COUNT(*) AS c FROM login_attempts WHERE email = ? AND created_at > ?',
    [email, since],
  );
  if ((recent?.c ?? 0) >= MAX_ATTEMPTS) {
    throw new AppError('Muitas tentativas. Aguarde 15 minutos e tente novamente.', 429, 'too_many_attempts');
  }

  const user = await db().first<UserRow>('SELECT * FROM users WHERE email = ?', [email]);
  // Conta da equipe (entra só pelo painel próprio) e conta excluída respondem igual a uma senha errada.
  const right = !!user && verifyPassword(password, user.password_hash);
  if (!user || !right || user.role !== 'merchant' || user.email.startsWith('excluida:')) {
    await db().run('INSERT INTO login_attempts (email, created_at) VALUES (?, ?)', [email, nowIso()]);
    throw new AppError('E-mail ou senha incorretos.', 401, 'invalid_credentials');
  }
  await db().run('DELETE FROM login_attempts WHERE email = ?', [email]);
  return user;
}

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
  personType?: 'pf' | 'pj';
  document?: string;
  legalName?: string;
  responsibleName?: string;
  phone?: string;
}

export async function registerMerchant(input: RegisterInput) {
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  const personType = input.personType ?? null;
  let document: string | null = null;
  let legalName: string | null = null;
  const responsible = (input.responsibleName ?? '').trim();
  const phone = (input.phone ?? '').replace(/\D/g, '');
  if (personType) {
    document = assertDocumentFor(personType, input.document ?? '');
    legalName = personType === 'pj' ? (input.legalName ?? '').trim() : responsible;
    if (personType === 'pj' && (legalName.length < 3 || legalName.length > 120)) throw new AppError('Informe a razão social da empresa.');
    if (responsible.length < 5 || responsible.length > 120) throw new AppError('Informe o nome completo do responsável.');
    if (phone && (phone.length < 10 || phone.length > 11)) throw new AppError('Telefone inválido. Use DDD + número.');
  }
  if (name.length < 2 || name.length > 80) throw new AppError('Informe o nome da loja (2 a 80 caracteres).');
  if (!isValidEmail(email)) throw new AppError('Informe um e-mail válido.');
  if (input.password.length < 8) throw new AppError('A senha deve ter pelo menos 8 caracteres.');

  const exists = await db().first('SELECT id FROM users WHERE email = ?', [email]);
  if (exists) throw new AppError('Este e-mail já está cadastrado.', 409, 'email_taken');

  const settings = await getSettings();
  const userId = newId('usr');
  const merchantId = newId('mch');
  const now = nowIso();

  await db().run(
    'INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [userId, email, name, hashPassword(input.password), 'merchant', now],
  );
  await db().run(
    `INSERT INTO merchants (id, user_id, brand_name, legal_name, document, phone, status, fee_bps, fixed_fee_cents, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'incomplete', ?, ?, ?, ?)`,
    [merchantId, userId, name, legalName, seal(document, 'document'), seal(phone || null, 'phone'), settings.defaultFeeBps, settings.defaultFixedFeeCents, now, now],
  );
  if (personType) {
    await db().run(
      'INSERT INTO merchant_profiles (merchant_id, person_type, responsible_name, updated_at) VALUES (?, ?, ?, ?)',
      [merchantId, personType, responsible, now],
    );
  }
  await grantToNewAccount(merchantId);
  await audit({ merchantId, actorType: 'merchant', actorId: userId, action: 'merchant.registered' });
  return { userId, merchantId };
}

export async function getMerchantByUserId(userId: string): Promise<MerchantRow | undefined> {
  return db().first<MerchantRow>('SELECT * FROM merchants WHERE user_id = ?', [userId]);
}

export async function getMerchantById(id: string): Promise<MerchantRow | undefined> {
  return db().first<MerchantRow>('SELECT * FROM merchants WHERE id = ?', [id]);
}

/**
 * Modo de teste (dez/2026): enquanto a Athenys não opera de verdade, contas sem documentos
 * podem criar produtos, checkouts, cobranças e chaves de API. Saques continuam exigindo aprovação.
 * Para voltar a exigir documentos, defina REQUIRE_DOCUMENTS=1 na Vercel (ou troque o padrão abaixo).
 * A antiga REQUIRE_APPROVAL não vale mais: o gabriel pediu (21/dez) para tirar a exigência de documentos.
 */
export function approvalRequired(): boolean {
  return (process.env.REQUIRE_DOCUMENTS ?? '0') === '1';
}

/** A conta pode operar (vender)? Aprovada, ou qualquer conta não bloqueada enquanto o modo de teste vale. */
export function canOperate(merchant: { status: string } | null | undefined): boolean {
  if (!merchant) return false;
  if (merchant.status === 'approved') return true;
  return !approvalRequired() && merchant.status !== 'rejected' && merchant.status !== 'suspended';
}

/** Saques movem dinheiro de verdade: exigem cadastro aprovado mesmo no modo de teste. */
export function assertFullyApproved(merchant: MerchantRow): void {
  if (merchant.status !== 'approved') {
    throw new AppError('Seu cadastro precisa estar aprovado para executar esta operação.', 403, 'merchant_not_approved');
  }
}

export function assertApproved(merchant: MerchantRow): void {
  if (!canOperate(merchant)) {
    throw new AppError(
      'Seu cadastro precisa estar aprovado para executar esta operação.',
      403,
      'merchant_not_approved',
    );
  }
}
