import { db } from '../db';
import { AppError, nowIso } from '../util';
import { audit } from './audit';

export type CheckoutSettings = {
  link_id: string;
  headline: string | null;
  message: string | null;
  accent_color: string | null;
  success_message: string | null;
  updated_at: string;
};

export const CHECKOUT_LIMITS = { headline: 80, message: 240, success: 240 } as const;

/** Configuração visual do checkout de um link. Campos vazios usam o padrão do lojista. */
export async function getCheckoutSettings(linkId: string): Promise<CheckoutSettings | null> {
  return (await db().first<CheckoutSettings>('SELECT * FROM checkout_settings WHERE link_id = ?', [linkId])) ?? null;
}

export async function listCheckoutSettings(merchantId: string): Promise<Record<string, CheckoutSettings>> {
  const rows = await db().all<CheckoutSettings>(
    `SELECT c.* FROM checkout_settings c JOIN payment_links l ON l.id = c.link_id WHERE l.merchant_id = ?`,
    [merchantId],
  );
  return Object.fromEntries(rows.map((r) => [r.link_id, r]));
}

export type CheckoutInput = { headline: string; message: string; accentColor: string; successMessage: string };

export function cleanCheckoutInput(input: CheckoutInput) {
  const clean = (v: string, max: number) => v.trim().slice(0, max) || null;
  const color = input.accentColor.trim();
  if (color && !/^#[0-9a-fA-F]{6}$/.test(color)) {
    throw new AppError('Cor de destaque deve estar no formato #RRGGBB.', 400, 'invalid_checkout');
  }
  return {
    headline: clean(input.headline, CHECKOUT_LIMITS.headline),
    message: clean(input.message, CHECKOUT_LIMITS.message),
    accent_color: color ? color.toLowerCase() : null,
    success_message: clean(input.successMessage, CHECKOUT_LIMITS.success),
  };
}

export async function saveCheckoutSettings(
  merchantId: string,
  linkId: string,
  input: CheckoutInput,
  actorId: string,
): Promise<void> {
  const owned = await db().first<{ id: string }>('SELECT id FROM payment_links WHERE id = ? AND merchant_id = ?', [linkId, merchantId]);
  if (!owned) throw new AppError('Link não encontrado.', 404, 'not_found');
  const c = cleanCheckoutInput(input);
  await db().run(
    `INSERT INTO checkout_settings (link_id, headline, message, accent_color, success_message, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(link_id) DO UPDATE SET headline = excluded.headline, message = excluded.message,
       accent_color = excluded.accent_color, success_message = excluded.success_message, updated_at = excluded.updated_at`,
    [linkId, c.headline, c.message, c.accent_color, c.success_message, nowIso()],
  );
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'checkout.updated', target: linkId });
}
