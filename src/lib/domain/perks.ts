import { db } from '../db';
import { NO_PERKS, type CheckoutPerks } from '../physical';
import { AppError, nowIso, parseBRL } from '../util';
import { cleanImageUrl } from './images';

/** Vantagens do checkout de produto físico: barra de aviso, desconto no Pix e brinde por valor. */

export type PerksInput = { notice: string; pixPercent: string; giftTitle: string; giftPhoto: string; giftFrom: string };

export function cleanPerks(input: PerksInput): CheckoutPerks {
  const pct = input.pixPercent.trim() || '0';
  if (!/^\d+$/.test(pct) || Number(pct) > 50) throw new AppError('Desconto no Pix: informe um número de 0 a 50.', 400, 'invalid_perks');
  const title = input.giftTitle.trim().slice(0, 60);
  const from = input.giftFrom.trim() ? parseBRL(input.giftFrom) : null;
  if (title && (from === null || !Number.isInteger(from) || from < 100)) throw new AppError('Brinde: informe a partir de qual valor ele é liberado.', 400, 'invalid_perks');
  return {
    notice: input.notice.trim().replace(/\s+/g, ' ').slice(0, 90),
    pixPercent: Number(pct),
    gift: title ? { title, photo: cleanImageUrl(input.giftPhoto, 'Foto do brinde'), fromCents: from! } : null,
  };
}

export async function savePerks(merchantId: string, linkId: string, input: PerksInput): Promise<void> {
  const p = cleanPerks(input);
  const owned = await db().first('SELECT id FROM payment_links WHERE id = ? AND merchant_id = ?', [linkId, merchantId]);
  if (!owned) throw new AppError('Link não encontrado.', 404, 'not_found');
  await db().run(
    `INSERT INTO checkout_perks (link_id, notice, pix_percent, gift_title, gift_photo, gift_from_cents, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(link_id) DO UPDATE SET notice = excluded.notice, pix_percent = excluded.pix_percent, gift_title = excluded.gift_title,
       gift_photo = excluded.gift_photo, gift_from_cents = excluded.gift_from_cents, updated_at = excluded.updated_at`,
    [linkId, p.notice || null, p.pixPercent, p.gift?.title ?? null, p.gift?.photo ?? null, p.gift?.fromCents ?? null, nowIso()],
  );
}

export async function getPerks(linkId: string): Promise<CheckoutPerks> {
  const r = await db().first<{ notice: string | null; pix_percent: number; gift_title: string | null; gift_photo: string | null; gift_from_cents: number | null }>(
    'SELECT notice, pix_percent, gift_title, gift_photo, gift_from_cents FROM checkout_perks WHERE link_id = ?',
    [linkId],
  );
  if (!r) return NO_PERKS;
  return {
    notice: r.notice ?? '',
    pixPercent: r.pix_percent,
    gift: r.gift_title && r.gift_from_cents !== null ? { title: r.gift_title, photo: r.gift_photo, fromCents: r.gift_from_cents } : null,
  };
}
