import { db } from '../db';
import { AppError, newId, nowIso, parseBRL } from '../util';
import { audit } from './audit';

/* ------------------------------------------------------------------ */
/* Cupons de desconto                                                   */
/* ------------------------------------------------------------------ */

export interface CouponRow {
  id: string;
  merchant_id: string;
  code: string;
  percent_off: number | null;
  amount_off_cents: number | null;
  max_uses: number | null;
  uses: number;
  expires_at: string | null;
  active: number;
  created_at: string;
}

export interface CouponInput {
  code: string;
  kind: 'percent' | 'amount';
  value: string; // "10" para percentual ou "25,00" para valor
  maxUses?: string | null;
  expiresAt?: string | null; // yyyy-mm-dd
}

export async function createCoupon(merchantId: string, input: CouponInput, actorId: string): Promise<string> {
  const code = input.code.trim().toUpperCase();
  if (!/^[A-Z0-9_-]{3,30}$/.test(code)) {
    throw new AppError('Código inválido: use de 3 a 30 letras, números, _ ou -.', 400, 'invalid_coupon');
  }
  let percent: number | null = null;
  let amount: number | null = null;
  if (input.kind === 'percent') {
    percent = Number(String(input.value).replace(',', '.'));
    if (!Number.isInteger(percent) || percent < 1 || percent > 90) {
      throw new AppError('Desconto percentual deve ser um inteiro de 1 a 90.', 400, 'invalid_coupon');
    }
  } else {
    amount = parseBRL(input.value);
    if (amount < 100) throw new AppError('Desconto em valor deve ser de pelo menos R$ 1,00.', 400, 'invalid_coupon');
  }
  let maxUses: number | null = null;
  if (input.maxUses && input.maxUses.trim()) {
    maxUses = Number(input.maxUses);
    if (!Number.isInteger(maxUses) || maxUses < 1) throw new AppError('Limite de usos inválido.', 400, 'invalid_coupon');
  }
  let expiresAt: string | null = null;
  if (input.expiresAt && input.expiresAt.trim()) {
    const d = new Date(`${input.expiresAt}T23:59:59-03:00`);
    if (Number.isNaN(d.getTime())) throw new AppError('Data de validade inválida.', 400, 'invalid_coupon');
    expiresAt = d.toISOString();
  }
  const id = newId('cpn');
  try {
    await db().run(
      `INSERT INTO coupons (id, merchant_id, code, percent_off, amount_off_cents, max_uses, uses, expires_at, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, 1, ?)`,
      [id, merchantId, code, percent, amount, maxUses, expiresAt, nowIso()],
    );
  } catch {
    throw new AppError('Já existe um cupom com esse código.', 409, 'duplicate_coupon');
  }
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'coupon.created', target: id, details: { code } });
  return id;
}

export async function listCoupons(merchantId: string): Promise<CouponRow[]> {
  return db().all<CouponRow>('SELECT * FROM coupons WHERE merchant_id = ? ORDER BY created_at DESC', [merchantId]);
}

export async function setCouponActive(merchantId: string, couponId: string, active: boolean, actorId: string): Promise<void> {
  const r = await db().run('UPDATE coupons SET active = ? WHERE id = ? AND merchant_id = ?', [active ? 1 : 0, couponId, merchantId]);
  if (r.changes === 0) throw new AppError('Cupom não encontrado.', 404, 'not_found');
  await audit({ merchantId, actorType: 'merchant', actorId, action: active ? 'coupon.enabled' : 'coupon.disabled', target: couponId });
}

export interface AppliedCoupon {
  id: string;
  code: string;
  discountCents: number;
}

/** Valida o cupom e calcula o desconto sobre o subtotal, sem consumir o uso. */
export async function previewCoupon(merchantId: string, rawCode: string, subtotalCents: number): Promise<AppliedCoupon> {
  const code = rawCode.trim().toUpperCase();
  if (!code) return { id: '', code: '', discountCents: 0 };
  const c = await db().first<CouponRow>('SELECT * FROM coupons WHERE merchant_id = ? AND code = ?', [merchantId, code]);
  if (!c || !c.active) throw new AppError('Cupom inválido ou inativo.', 400, 'invalid_coupon');
  if (c.expires_at && new Date(c.expires_at).getTime() < Date.now()) {
    throw new AppError('Este cupom expirou.', 400, 'coupon_expired');
  }
  if (c.max_uses !== null && c.uses >= c.max_uses) throw new AppError('Este cupom atingiu o limite de usos.', 400, 'coupon_exhausted');
  const raw = c.percent_off !== null ? Math.floor((subtotalCents * c.percent_off) / 100) : (c.amount_off_cents ?? 0);
  const discount = Math.min(raw, subtotalCents - 100);
  return { id: c.id, code: c.code, discountCents: Math.max(0, discount) };
}

/** Consome um uso do cupom de forma atômica. Retorna false se o limite foi atingido na corrida. */
export async function consumeCoupon(couponId: string): Promise<boolean> {
  const r = await db().run(
    'UPDATE coupons SET uses = uses + 1 WHERE id = ? AND (max_uses IS NULL OR uses < max_uses)',
    [couponId],
  );
  return r.changes === 1;
}

/* ------------------------------------------------------------------ */
/* Order bump (oferta adicional no checkout de um link)                 */
/* ------------------------------------------------------------------ */

export interface OrderBumpRow {
  id: string;
  link_id: string;
  title: string;
  description: string | null;
  amount_cents: number;
  active: number;
  created_at: string;
  /** Foto da oferta, quando houver. */
  photo?: string | null;
}

export async function createOrderBump(
  merchantId: string,
  linkId: string,
  title: string,
  description: string,
  amountRaw: string,
  actorId: string,
  photo: string | null = null,
): Promise<void> {
  const link = await db().first<{ id: string }>('SELECT id FROM payment_links WHERE id = ? AND merchant_id = ?', [linkId, merchantId]);
  if (!link) throw new AppError('Link não encontrado.', 404, 'not_found');
  const cleanTitle = title.trim();
  if (cleanTitle.length < 2 || cleanTitle.length > 80) throw new AppError('Título da oferta inválido (2 a 80 caracteres).', 400, 'invalid_bump');
  const amount = parseBRL(amountRaw);
  if (amount < 100) throw new AppError('Valor da oferta deve ser de pelo menos R$ 1,00.', 400, 'invalid_bump');
  const id = newId('bmp');
  await db().run(
    'INSERT INTO order_bumps (id, link_id, title, description, amount_cents, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)',
    [id, linkId, cleanTitle, description.trim().slice(0, 240) || null, amount, nowIso()],
  );
  if (photo) await db().run('INSERT INTO bump_photos (bump_id, url) VALUES (?, ?)', [id, photo]);
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'order_bump.created', target: id, details: { linkId } });
}

export async function listOrderBumps(linkId: string): Promise<OrderBumpRow[]> {
  return db().all<OrderBumpRow>(
    `SELECT b.*, f.url AS photo FROM order_bumps b LEFT JOIN bump_photos f ON f.bump_id = b.id
      WHERE b.link_id = ? AND b.active = 1 ORDER BY b.created_at`,
    [linkId],
  );
}

export async function getOrderBump(linkId: string, bumpId: string): Promise<OrderBumpRow | undefined> {
  return db().first<OrderBumpRow>('SELECT * FROM order_bumps WHERE id = ? AND link_id = ? AND active = 1', [bumpId, linkId]);
}

export async function removeOrderBump(merchantId: string, bumpId: string, actorId: string): Promise<void> {
  const r = await db().run(
    `UPDATE order_bumps SET active = 0 WHERE id = ? AND link_id IN (SELECT id FROM payment_links WHERE merchant_id = ?)`,
    [bumpId, merchantId],
  );
  if (r.changes === 0) throw new AppError('Oferta não encontrada.', 404, 'not_found');
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'order_bump.removed', target: bumpId });
}

/* ------------------------------------------------------------------ */
/* Pixels de conversão                                                  */
/* ------------------------------------------------------------------ */

export const PIXEL_PROVIDERS = {
  meta: { label: 'Meta (Facebook) Pixel', hint: 'ID numérico, como 1234567890' },
  google: { label: 'Google Ads / GA4', hint: 'ID no formato G-XXXXXXX ou AW-XXXXXXX' },
  tiktok: { label: 'TikTok Pixel', hint: 'ID alfanumérico do pixel' },
} as const;

export type PixelProvider = keyof typeof PIXEL_PROVIDERS;

export interface PixelRow {
  id: string;
  merchant_id: string;
  provider: PixelProvider;
  pixel_id: string;
  created_at: string;
}

export function assertPixelId(provider: PixelProvider, raw: string): string {
  const id = raw.trim();
  const pattern =
    provider === 'meta' ? /^\d{5,20}$/ : provider === 'google' ? /^(G|AW|GT)-[A-Z0-9]{4,15}$/i : /^[A-Z0-9]{8,30}$/i;
  if (!pattern.test(id)) throw new AppError(`ID inválido para ${PIXEL_PROVIDERS[provider].label}. ${PIXEL_PROVIDERS[provider].hint}.`, 400, 'invalid_pixel');
  return id;
}

export async function setPixel(merchantId: string, provider: PixelProvider, rawId: string, actorId: string): Promise<void> {
  const pixelId = rawId.trim() ? assertPixelId(provider, rawId) : '';
  if (!pixelId) {
    await db().run('DELETE FROM merchant_pixels WHERE merchant_id = ? AND provider = ?', [merchantId, provider]);
    await audit({ merchantId, actorType: 'merchant', actorId, action: 'pixel.removed', target: provider });
    return;
  }
  await db().run('DELETE FROM merchant_pixels WHERE merchant_id = ? AND provider = ?', [merchantId, provider]);
  await db().run(
    'INSERT INTO merchant_pixels (id, merchant_id, provider, pixel_id, created_at) VALUES (?, ?, ?, ?, ?)',
    [newId('pxl'), merchantId, provider, pixelId, nowIso()],
  );
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'pixel.saved', target: provider });
}

export async function listPixels(merchantId: string): Promise<PixelRow[]> {
  return db().all<PixelRow>('SELECT * FROM merchant_pixels WHERE merchant_id = ?', [merchantId]);
}

/* ------------------------------------------------------------------ */
/* Cobrança com cupom (usado pela API)                                  */
/* ------------------------------------------------------------------ */

/**
 * Aplica um cupom ao valor, consome um uso de forma atômica e executa `create`
 * com o valor final. Se `create` falhar, o uso é devolvido.
 */
export async function chargeWithCoupon<T>(
  merchantId: string,
  amountCents: number,
  couponCode: string | null | undefined,
  create: (finalAmountCents: number, metadata: Record<string, string>) => Promise<T>,
): Promise<T> {
  const metadata: Record<string, string> = {};
  let finalAmount = amountCents;
  let couponId: string | null = null;
  if (couponCode && String(couponCode).trim()) {
    const applied = await previewCoupon(merchantId, String(couponCode), amountCents);
    if (applied.id) {
      if (!(await consumeCoupon(applied.id))) throw new AppError('Este cupom atingiu o limite de usos.', 400, 'coupon_exhausted');
      couponId = applied.id;
      finalAmount = amountCents - applied.discountCents;
      metadata.coupon = applied.code;
      metadata.subtotal_cents = String(amountCents);
    }
  }
  try {
    return await create(finalAmount, metadata);
  } catch (err) {
    if (couponId) await db().run('UPDATE coupons SET uses = uses - 1 WHERE id = ? AND uses > 0', [couponId]);
    throw err;
  }
}
