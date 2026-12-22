import crypto from 'node:crypto';
import { db } from '../db';
import { allowWithoutSplit, getPixProvider, type PixProvider } from '../providers';
import { AppError, nowIso } from '../util';
import type { MerchantRow } from '../types';

/** txid de cobrança Pix: 32 caracteres hexadecimais (o padrão exige entre 26 e 35 alfanuméricos). */
export function newTxid(): string {
  return crypto.randomBytes(16).toString('hex');
}

interface AccountRow {
  status: 'pending' | 'active' | 'blocked';
  subaccount_ref: string | null;
}

async function saveAccount(merchantId: string, provider: string, ref: string | null, status: AccountRow['status'], lastError: string | null) {
  const now = nowIso();
  await db().run(
    `INSERT INTO provider_accounts (merchant_id, provider, subaccount_ref, status, last_error, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(merchant_id) DO UPDATE SET provider = excluded.provider, subaccount_ref = excluded.subaccount_ref,
       status = excluded.status, last_error = excluded.last_error, updated_at = excluded.updated_at`,
    [merchantId, provider, ref, status, lastError, now, now],
  );
}

/**
 * Cria (ou registra como pendente) a conta de recebimento do lojista no parceiro.
 * Chamado na aprovação. Sem parceiro configurado, não faz nada. Nunca lança erro para a aprovação.
 */
export async function ensureProviderAccount(merchant: MerchantRow): Promise<'none' | 'pending' | 'active'> {
  const provider = getPixProvider();
  if (!provider) return 'none';
  const current = await db().first<AccountRow>('SELECT status, subaccount_ref FROM provider_accounts WHERE merchant_id = ?', [merchant.id]);
  if (current?.status === 'active') return 'active';

  if (!provider.capabilities.subaccount) {
    await saveAccount(merchant.id, provider.name, null, 'pending', 'Aguardando o parceiro confirmar a criação de subconta por API.');
    return 'pending';
  }
  try {
    const { ref } = await provider.createSubaccount({
      merchantId: merchant.id,
      name: merchant.brand_name,
      document: merchant.document ?? '',
    });
    await saveAccount(merchant.id, provider.name, ref, 'active', null);
    return 'active';
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Falha desconhecida ao criar a conta no parceiro.';
    await saveAccount(merchant.id, provider.name, null, 'pending', message.slice(0, 300));
    return 'pending';
  }
}

/** Chamado depois de aprovar o cadastro no painel admin. */
export async function provisionApprovedMerchant(merchantId: string): Promise<void> {
  const merchant = await db().first<MerchantRow>('SELECT * FROM merchants WHERE id = ?', [merchantId]);
  if (merchant) await ensureProviderAccount(merchant);
}

/**
 * Antes de criar uma cobrança pelo parceiro: o parceiro precisa ter split confirmado e a conta do lojista ativa.
 * Sem isso, o dinheiro iria inteiro para a conta da plataforma, o que o modelo não permite.
 */
export async function assertProviderReady(merchantId: string, provider: PixProvider): Promise<string | null> {
  if (!provider.capabilities.split) {
    // Cobrança sem split por decisão explícita: não precisa de subconta, o valor entra na conta da plataforma.
    if (allowWithoutSplit()) return null;
    throw new AppError('Recebimento por Pix ainda não está disponível: aguardando a integração com o parceiro.', 503, 'provider_unavailable');
  }
  const row = await db().first<AccountRow>('SELECT status, subaccount_ref FROM provider_accounts WHERE merchant_id = ?', [merchantId]);
  if (!row || row.status !== 'active' || !row.subaccount_ref) {
    throw new AppError('A conta de recebimento deste lojista ainda não foi criada no parceiro.', 409, 'provider_account_pending');
  }
  return row.subaccount_ref;
}
