import { db } from '../db';
import { hasPermission } from '../permissions';
import { AppError, addMinutes, appUrl, nowIso, randomToken, sha256 } from '../util';
import type { MerchantRow } from '../types';
import { audit } from './audit';
import { listMerchantAccess } from './team';

export const LINK_MINUTES = 20;
const MAX_PER_HOUR = 10;
const OPEN = ['incomplete', 'rejected'];

/**
 * Link do QR Code: abre no celular só a tela de tirar as fotos, sem entrar na conta.
 * Quem tem o link consegue enviar documento, e mais nada: não vê dados nem arquivos já enviados.
 * Gerar outro derruba o anterior.
 */
export async function createKycLink(merchant: Pick<MerchantRow, 'id' | 'status'>, userId: string): Promise<{ url: string; expiresAt: string }> {
  if (!OPEN.includes(merchant.status)) throw new AppError('Os documentos estão travados enquanto a equipe analisa o cadastro.', 409, 'locked');
  const recent = await db().first<{ n: number }>('SELECT COUNT(*) AS n FROM kyc_links WHERE merchant_id = ? AND created_at > ?', [merchant.id, new Date(Date.now() - 3_600_000).toISOString()]);
  if (Number(recent?.n ?? 0) >= MAX_PER_HOUR) throw new AppError('Muitos QR Codes gerados. Espere um pouco e tente de novo.', 429, 'too_many_links');
  const token = randomToken();
  const now = nowIso();
  const expiresAt = addMinutes(LINK_MINUTES);
  await db().run('UPDATE kyc_links SET revoked_at = ? WHERE merchant_id = ? AND revoked_at IS NULL', [now, merchant.id]);
  await db().run('INSERT INTO kyc_links (id, merchant_id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)', [sha256(token), merchant.id, userId, now, expiresAt]);
  await audit({ merchantId: merchant.id, actorType: 'merchant', actorId: userId, action: 'kyc.link_created', target: merchant.id });
  return { url: `${appUrl()}/documentos/${token}`, expiresAt };
}

/** Confere o link a cada uso: prazo, cadastro ainda aberto e se quem gerou continua podendo mexer no cadastro. */
export async function openKycLink(token: string): Promise<{ merchant: MerchantRow; userId: string; expiresAt: string } | null> {
  if (!/^[\w-]{43}$/.test(token)) return null;
  const link = await db().first<{ merchant_id: string; user_id: string; expires_at: string; revoked_at: string | null }>(
    'SELECT merchant_id, user_id, expires_at, revoked_at FROM kyc_links WHERE id = ?',
    [sha256(token)],
  );
  if (!link || link.revoked_at || link.expires_at <= nowIso()) return null;
  const access = (await listMerchantAccess(link.user_id)).find((a) => a.merchant.id === link.merchant_id);
  if (!access || !hasPermission(access.role, 'settings.manage') || !OPEN.includes(access.merchant.status)) return null;
  return { merchant: access.merchant, userId: link.user_id, expiresAt: link.expires_at };
}
