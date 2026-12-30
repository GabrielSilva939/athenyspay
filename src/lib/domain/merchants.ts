import { db } from '../db';
import { seal } from '../vault';
import { AppError, isValidDocument, newId, nowIso } from '../util';
import { audit } from './audit';
import { parseImage } from './images';
import type { MerchantRow } from '../types';

export interface ProfileInput {
  brandName: string;
  legalName: string;
  document: string;
  website?: string;
  phone?: string;
  withdrawalPixKey?: string;
}

export async function updateProfile(merchantId: string, input: ProfileInput): Promise<void> {
  const brandName = input.brandName.trim();
  const legalName = input.legalName.trim();
  const document = input.document.replace(/\D/g, '');
  const website = (input.website ?? '').trim();
  const phone = (input.phone ?? '').replace(/\D/g, '');
  const pixKey = (input.withdrawalPixKey ?? '').trim();

  if (brandName.length < 2 || brandName.length > 80) throw new AppError('Nome da marca inválido.');
  if (legalName && (legalName.length < 3 || legalName.length > 120)) throw new AppError('Razão social inválida.');
  if (document && !isValidDocument(document)) throw new AppError('CPF ou CNPJ inválido.');
  if (website && !/^https?:\/\/[^\s]+$/.test(website)) throw new AppError('O site deve começar com http:// ou https://.');
  if (phone && (phone.length < 10 || phone.length > 13)) throw new AppError('Telefone inválido.');
  if (pixKey.length > 77) throw new AppError('Chave Pix muito longa.');

  await db().run(
    `UPDATE merchants SET brand_name = ?, legal_name = ?, document = ?, website = ?, phone = ?,
       withdrawal_pix_key = ?, updated_at = ? WHERE id = ?`,
    [brandName, legalName || null, seal(document || null, 'document'), website || null, seal(phone || null, 'phone'), seal(pixKey || null, 'withdrawal_pix_key'), nowIso(), merchantId],
  );
  await audit({ merchantId, actorType: 'merchant', action: 'merchant.profile_updated' });
}

/** Cor e logo do checkout. `logo`: imagem nova (data URL), `null` para tirar ou `undefined` para manter o atual. */
export async function updateBranding(merchantId: string, color: string, logo: string | null | undefined): Promise<void> {
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw new AppError('Use uma cor no formato #RRGGBB.');
  const now = nowIso();
  if (logo === undefined) {
    await db().run('UPDATE merchants SET brand_color = ?, updated_at = ? WHERE id = ?', [color, now, merchantId]);
  } else {
    let id = '';
    if (logo) {
      const img = parseImage(logo);
      id = newId('logo');
      await db().run('INSERT INTO brand_logos (id, merchant_id, mime, data, created_at) VALUES (?, ?, ?, ?, ?)', [id, merchantId, img.mime, img.data, now]);
    }
    await db().run('UPDATE merchants SET brand_color = ?, brand_logo_url = ?, updated_at = ? WHERE id = ?', [color, id ? `/api/public/logo/${id}` : null, now, merchantId]);
    await db().run('DELETE FROM brand_logos WHERE merchant_id = ? AND id <> ?', [merchantId, id]);
  }
  await audit({ merchantId, actorType: 'merchant', action: 'merchant.branding_updated' });
}

export async function getBrandLogo(id: string): Promise<{ mime: string; data: string } | undefined> {
  return db().first<{ mime: string; data: string }>('SELECT mime, data FROM brand_logos WHERE id = ? UNION ALL SELECT mime, data FROM checkout_store_logos WHERE id = ?', [id, id]);
}

/** Envia o cadastro para análise. Exige razão social e documento. */
export async function submitForReview(merchant: MerchantRow): Promise<void> {
  if (!merchant.legal_name || !merchant.document) {
    throw new AppError('Preencha razão social e CPF/CNPJ antes de enviar para análise.');
  }
  if (!['incomplete', 'rejected'].includes(merchant.status)) {
    throw new AppError('Este cadastro já foi enviado ou está em outra etapa.', 409, 'invalid_state');
  }
  await db().run(
    `UPDATE merchants SET status = 'under_review', status_reason = NULL, updated_at = ?
     WHERE id = ? AND status IN ('incomplete', 'rejected')`,
    [nowIso(), merchant.id],
  );
  await audit({ merchantId: merchant.id, actorType: 'merchant', action: 'merchant.submitted_for_review' });
}

export type ReviewAction = 'approve' | 'reject' | 'suspend' | 'reactivate';

const TRANSITIONS: Record<ReviewAction, { from: string; to: string }> = {
  approve: { from: 'under_review', to: 'approved' },
  reject: { from: 'under_review', to: 'rejected' },
  suspend: { from: 'approved', to: 'suspended' },
  reactivate: { from: 'suspended', to: 'approved' },
};

export async function reviewMerchant(
  merchantId: string,
  action: ReviewAction,
  adminId: string,
  reason?: string,
): Promise<void> {
  const t = TRANSITIONS[action];
  const result = await db().run(
    `UPDATE merchants SET status = ?, status_reason = ?, updated_at = ? WHERE id = ? AND status = ?`,
    [t.to, reason?.trim() || null, nowIso(), merchantId, t.from],
  );
  if (result.changes === 0) {
    throw new AppError('Este cadastro não pode receber esta ação no status atual.', 409, 'invalid_state');
  }
  await audit({
    merchantId,
    actorType: 'admin',
    actorId: adminId,
    action: `merchant.${action}`,
    target: merchantId,
    details: { reason: reason ?? null },
  });
}

export async function updateMerchantFees(
  merchantId: string,
  feeBps: number,
  fixedFeeCents: number,
  adminId: string,
): Promise<void> {
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > 2000) throw new AppError('Taxa percentual inválida (0 a 2000 bps).');
  if (!Number.isInteger(fixedFeeCents) || fixedFeeCents < 0 || fixedFeeCents > 10000) {
    throw new AppError('Taxa fixa inválida (0 a R$ 100,00).');
  }
  await db().run('UPDATE merchants SET fee_bps = ?, fixed_fee_cents = ?, updated_at = ? WHERE id = ?', [
    feeBps,
    fixedFeeCents,
    nowIso(),
    merchantId,
  ]);
  await audit({
    merchantId,
    actorType: 'admin',
    actorId: adminId,
    action: 'merchant.fees_updated',
    target: merchantId,
    details: { feeBps, fixedFeeCents },
  });
}
