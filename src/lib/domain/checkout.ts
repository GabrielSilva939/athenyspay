import { db } from '../db';
import { parseLayout, sanitizeLayout, type Layout } from '../checkout-layout';
import { AppError, nowIso } from '../util';
import { audit } from './audit';
import { cleanImageUrl, setLinkPhoto } from './images';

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

/* ------------------------------------------------------------------ */
/* Recursos extras do checkout Athenys                                  */
/* ------------------------------------------------------------------ */

export type Testimonial = { name: string; text: string };

export type CheckoutExtras = {
  /** Foto do link. Nula quando o checkout usa a imagem do produto ou nenhuma. */
  image_url: string | null;
  banner_url: string | null;
  timer_minutes: number;
  timer_text: string | null;
  guarantee_days: number;
  testimonials: Testimonial[];
  show_sales_count: boolean;
  require_phone: boolean;
  require_document: boolean;
};

export const DEFAULT_EXTRAS: CheckoutExtras = {
  image_url: null,
  banner_url: null,
  timer_minutes: 0,
  timer_text: null,
  guarantee_days: 0,
  testimonials: [],
  show_sales_count: false,
  require_phone: false,
  require_document: false,
};

type ExtrasRow = {
  link_id: string | null;
  image_url: string | null;
  banner_url: string | null;
  timer_minutes: number;
  timer_text: string | null;
  guarantee_days: number;
  testimonials: string | null;
  show_sales_count: number;
  require_phone: number;
  require_document: number;
};

function parseTestimonials(raw: string | null): Testimonial[] {
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list)
      ? list.filter((t) => t && typeof t.name === 'string' && typeof t.text === 'string').slice(0, 3)
      : [];
  } catch {
    return [];
  }
}

export async function getCheckoutExtras(linkId: string): Promise<CheckoutExtras> {
  const r = await db().first<ExtrasRow>(
    `SELECT e.*, f.url AS image_url FROM (SELECT ? AS id) l
       LEFT JOIN checkout_extras e ON e.link_id = l.id LEFT JOIN link_photos f ON f.link_id = l.id`,
    [linkId],
  );
  if (!r?.link_id) return { ...DEFAULT_EXTRAS, image_url: r?.image_url ?? null };
  return {
    image_url: r.image_url,
    banner_url: r.banner_url,
    timer_minutes: r.timer_minutes,
    timer_text: r.timer_text,
    guarantee_days: r.guarantee_days,
    testimonials: parseTestimonials(r.testimonials),
    show_sales_count: !!r.show_sales_count,
    require_phone: !!r.require_phone,
    require_document: !!r.require_document,
  };
}

export type ExtrasInput = {
  /** Sem o campo, a foto atual é mantida. Vazio tira a foto. */
  imageUrl?: string;
  bannerUrl: string;
  timerMinutes: string;
  timerText: string;
  guaranteeDays: string;
  testimonials: Testimonial[];
  showSalesCount: boolean;
  requirePhone: boolean;
  requireDocument: boolean;
};

export function cleanExtrasInput(input: ExtrasInput): CheckoutExtras {
  const int = (v: string, max: number, label: string) => {
    const t = v.trim();
    if (!t) return 0;
    if (!/^\d+$/.test(t) || Number(t) > max) throw new AppError(`${label}: informe um número de 0 a ${max}.`, 400, 'invalid_checkout');
    return Number(t);
  };
  return {
    image_url: cleanImageUrl(input.imageUrl ?? '', 'Foto'),
    banner_url: cleanImageUrl(input.bannerUrl, 'Banner'),
    timer_minutes: int(input.timerMinutes, 120, 'Contador'),
    timer_text: input.timerText.trim().slice(0, 80) || null,
    guarantee_days: int(input.guaranteeDays, 90, 'Garantia'),
    testimonials: input.testimonials
      .map((t) => ({ name: t.name.trim().slice(0, 40), text: t.text.trim().slice(0, 240) }))
      .filter((t) => t.name && t.text)
      .slice(0, 3),
    show_sales_count: input.showSalesCount,
    require_phone: input.requirePhone,
    require_document: input.requireDocument,
  };
}

export async function saveCheckoutExtras(merchantId: string, linkId: string, input: ExtrasInput, actorId: string): Promise<void> {
  const owned = await db().first<{ id: string }>('SELECT id FROM payment_links WHERE id = ? AND merchant_id = ?', [linkId, merchantId]);
  if (!owned) throw new AppError('Link não encontrado.', 404, 'not_found');
  const e = cleanExtrasInput(input);
  const photo = input.imageUrl === undefined ? null : setLinkPhoto(linkId, e.image_url);
  const extras = db().run(
    `INSERT INTO checkout_extras (link_id, banner_url, timer_minutes, timer_text, guarantee_days, testimonials, show_sales_count, require_phone, require_document, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(link_id) DO UPDATE SET banner_url = excluded.banner_url, timer_minutes = excluded.timer_minutes,
       timer_text = excluded.timer_text, guarantee_days = excluded.guarantee_days, testimonials = excluded.testimonials,
       show_sales_count = excluded.show_sales_count, require_phone = excluded.require_phone,
       require_document = excluded.require_document, updated_at = excluded.updated_at`,
    [linkId, e.banner_url, e.timer_minutes, e.timer_text, e.guarantee_days, JSON.stringify(e.testimonials),
      e.show_sales_count ? 1 : 0, e.require_phone ? 1 : 0, e.require_document ? 1 : 0, nowIso()],
  );
  await Promise.all([extras, photo]);
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'checkout.extras_updated', target: linkId });
}

/** Vendas pagas do link nas últimas 24 horas (prova social real, nunca inventada). */
export async function recentSalesCount(linkId: string): Promise<number> {
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const r = await db().first<{ n: number }>(
    `SELECT COUNT(*) AS n FROM payments WHERE payment_link_id = ? AND status = 'paid' AND paid_at >= ?`,
    [linkId, since],
  );
  return r?.n ?? 0;
}

/* ------------------------------------------------------------------ */
/* Construtor de checkout                                               */
/* ------------------------------------------------------------------ */

export async function getCheckoutLayout(linkId: string): Promise<Layout | null> {
  const r = await db().first<{ layout: string }>('SELECT layout FROM checkout_layouts WHERE link_id = ?', [linkId]);
  return parseLayout(r?.layout);
}

export async function saveCheckoutLayout(merchantId: string, linkId: string, raw: unknown, actorId: string): Promise<Layout> {
  const owned = await db().first<{ id: string }>('SELECT id FROM payment_links WHERE id = ? AND merchant_id = ?', [linkId, merchantId]);
  if (!owned) throw new AppError('Checkout não encontrado.', 404, 'not_found');
  const layout = sanitizeLayout(raw);
  const json = JSON.stringify(layout);
  if (json.length > 60_000) throw new AppError('O checkout ficou grande demais. Remova alguns componentes.', 400, 'invalid_checkout');
  await db().run(
    `INSERT INTO checkout_layouts (link_id, layout, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(link_id) DO UPDATE SET layout = excluded.layout, updated_at = excluded.updated_at`,
    [linkId, json, nowIso()],
  );
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'checkout.layout_saved', target: linkId });
  return layout;
}

/** Primeiros nomes de compradores reais recentes, para a notificação de compra (nunca inventados). */
export async function recentBuyers(linkId: string, limit = 8): Promise<{ name: string; at: string }[]> {
  const rows = await db().all<{ customer_name: string; paid_at: string }>(
    `SELECT customer_name, paid_at FROM payments WHERE payment_link_id = ? AND status = 'paid' AND paid_at >= ? ORDER BY paid_at DESC LIMIT ?`,
    [linkId, new Date(Date.now() - 7 * 86_400_000).toISOString(), limit],
  );
  return rows.map((r) => ({ name: r.customer_name.trim().split(/\s+/)[0].slice(0, 20), at: r.paid_at }));
}
