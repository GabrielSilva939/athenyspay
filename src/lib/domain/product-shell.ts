import { db } from '../db';
import { AppError, assertAmountCents, newId, nowIso, parseBRL } from '../util';
import { audit } from './audit';
import { getProduct, type ProductRow } from './products';
import type { PaymentLinkRow } from '../types';

/**
 * Página do produto (estrutura igual à da Cakto): configurações extras, imagem enviada pelo painel,
 * ofertas com preço e link próprios, upsell e promoção de saída.
 */

export type Delivery = 'external' | 'email' | 'physical';

export interface ProductSettings {
  internal_name: string | null;
  category: string | null;
  guarantee_days: number;
  video_url: string | null;
  delivery: Delivery;
  confirm_email: boolean;
  coupon_field: boolean;
  request_address: boolean;
  support_email: string | null;
  support_whatsapp: string | null;
  producer_name: string | null;
  sales_page_url: string | null;
  upsell_link_id: string | null;
  upsell_title: string | null;
  thankyou_url: string | null;
  exit_enabled: boolean;
  exit_title: string | null;
  exit_coupon: string | null;
}

export const CATEGORIES = [
  'Educação',
  'Negócios e Carreira',
  'Marketing Digital',
  'Finanças e Investimentos',
  'Saúde e Esportes',
  'Desenvolvimento Pessoal',
  'Tecnologia da Informação',
  'Moda e Beleza',
  'Casa e Construção',
  'Culinária e Gastronomia',
  'Entretenimento',
  'Outros',
] as const;

export const DELIVERY_LABELS: Record<Delivery, { title: string; text: string }> = {
  external: { title: 'Área de membros externa', text: 'Seu curso ou conteúdo em outra plataforma' },
  email: { title: 'Acesso por e-mail', text: 'Link de acesso enviado ao comprador' },
  physical: { title: 'Produto físico', text: 'Enviado pelo correio ou transportadora' },
};

const DEFAULTS: ProductSettings = {
  internal_name: null,
  category: null,
  guarantee_days: 7,
  video_url: null,
  delivery: 'email',
  confirm_email: false,
  coupon_field: true,
  request_address: false,
  support_email: null,
  support_whatsapp: null,
  producer_name: null,
  sales_page_url: null,
  upsell_link_id: null,
  upsell_title: null,
  thankyou_url: null,
  exit_enabled: false,
  exit_title: null,
  exit_coupon: null,
};

type Row = Omit<ProductSettings, 'confirm_email' | 'coupon_field' | 'request_address' | 'exit_enabled'> & {
  confirm_email: number;
  coupon_field: number;
  request_address: number;
  exit_enabled: number;
};

export async function getProductSettings(productId: string, kind?: ProductRow['kind']): Promise<ProductSettings> {
  const r = await db().first<Row>('SELECT * FROM product_settings WHERE product_id = ?', [productId]);
  if (!r) return { ...DEFAULTS, delivery: kind === 'physical' ? 'physical' : 'email' };
  return {
    internal_name: r.internal_name,
    category: r.category,
    guarantee_days: r.guarantee_days,
    video_url: r.video_url,
    delivery: r.delivery,
    confirm_email: !!r.confirm_email,
    coupon_field: !!r.coupon_field,
    request_address: !!r.request_address,
    support_email: r.support_email,
    support_whatsapp: r.support_whatsapp,
    producer_name: r.producer_name,
    sales_page_url: r.sales_page_url,
    upsell_link_id: r.upsell_link_id,
    upsell_title: r.upsell_title,
    thankyou_url: r.thankyou_url,
    exit_enabled: !!r.exit_enabled,
    exit_title: r.exit_title,
    exit_coupon: r.exit_coupon,
  };
}

const COLS: (keyof ProductSettings)[] = [
  'internal_name', 'category', 'guarantee_days', 'video_url', 'delivery', 'confirm_email', 'coupon_field', 'request_address',
  'support_email', 'support_whatsapp', 'producer_name', 'sales_page_url', 'upsell_link_id', 'upsell_title', 'thankyou_url',
  'exit_enabled', 'exit_title', 'exit_coupon',
];

/** Grava só os campos informados; os demais continuam como estão. */
export async function saveProductSettings(merchantId: string, productId: string, patch: Partial<ProductSettings>, actorId: string): Promise<void> {
  const product = await getProduct(merchantId, productId);
  if (!product) throw new AppError('Produto não encontrado.', 404, 'not_found');
  const merged = { ...(await getProductSettings(productId, product.kind)), ...patch };
  const values = COLS.map((c) => {
    const v = merged[c];
    return typeof v === 'boolean' ? (v ? 1 : 0) : v;
  });
  await db().run(
    `INSERT INTO product_settings (product_id, ${COLS.join(', ')}, updated_at)
     VALUES (?, ${COLS.map(() => '?').join(', ')}, ?)
     ON CONFLICT(product_id) DO UPDATE SET ${COLS.map((c) => `${c} = excluded.${c}`).join(', ')}, updated_at = excluded.updated_at`,
    [productId, ...values, nowIso()],
  );
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'product.settings_updated', target: productId, details: { fields: Object.keys(patch) } });
}

/* ----------------------------- Validações ----------------------------- */

export function cleanHttpsUrl(raw: string, label: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error();
    return u.toString().slice(0, 500);
  } catch {
    throw new AppError(`${label}: informe um endereço completo, começando com https://`, 400, 'invalid_product');
  }
}

/** Aceita link do YouTube, Vimeo ou arquivo .mp4 e devolve como deve ser exibido no checkout. */
export function videoEmbed(url: string | null): { type: 'iframe' | 'video'; src: string } | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, '');
    if (host === 'youtube.com' || host === 'm.youtube.com') {
      const id = u.searchParams.get('v') ?? u.pathname.match(/\/(?:shorts|embed)\/([\w-]{6,})/)?.[1];
      if (id && /^[\w-]{6,20}$/.test(id)) return { type: 'iframe', src: `https://www.youtube-nocookie.com/embed/${id}?rel=0` };
    }
    if (host === 'youtu.be') {
      const id = u.pathname.slice(1);
      if (/^[\w-]{6,20}$/.test(id)) return { type: 'iframe', src: `https://www.youtube-nocookie.com/embed/${id}?rel=0` };
    }
    if (host === 'vimeo.com') {
      const id = u.pathname.match(/^\/(\d+)/)?.[1];
      if (id) return { type: 'iframe', src: `https://player.vimeo.com/video/${id}` };
    }
    if (u.protocol === 'https:' && /\.mp4$/i.test(u.pathname)) return { type: 'video', src: u.toString() };
  } catch {
    /* inválido */
  }
  return null;
}

export function cleanWhatsapp(raw: string): string | null {
  const d = raw.replace(/\D/g, '');
  if (!d) return null;
  if (d.length < 10 || d.length > 13) throw new AppError('WhatsApp inválido: use DDD e número.', 400, 'invalid_product');
  return d.startsWith('55') ? d : `55${d}`;
}

/* ----------------------------- Imagem ----------------------------- */

const MAX_IMAGE_BYTES = 450_000;

/** Recebe um data URL (JPEG/PNG/WebP), guarda e aponta a imagem do produto para a rota pública. */
export async function saveProductImage(merchantId: string, productId: string, dataUrl: string, actorId: string): Promise<string> {
  const product = await getProduct(merchantId, productId);
  if (!product) throw new AppError('Produto não encontrado.', 404, 'not_found');
  const m = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw new AppError('Imagem inválida. Use JPG, PNG ou WebP.', 400, 'invalid_image');
  if (Math.floor((m[2].length * 3) / 4) > MAX_IMAGE_BYTES) throw new AppError('Imagem grande demais (máximo 450 KB depois de reduzida).', 400, 'invalid_image');
  const now = nowIso();
  await db().run(
    `INSERT INTO product_images (product_id, mime, data, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(product_id) DO UPDATE SET mime = excluded.mime, data = excluded.data, updated_at = excluded.updated_at`,
    [productId, m[1], m[2], now],
  );
  const url = `/api/public/produto-imagem/${productId}?v=${Date.parse(now)}`;
  await db().run('UPDATE products SET image_url = ?, updated_at = ? WHERE id = ?', [url, now, productId]);
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'product.image_updated', target: productId });
  return url;
}

export async function removeProductImage(merchantId: string, productId: string, actorId: string): Promise<void> {
  const product = await getProduct(merchantId, productId);
  if (!product) throw new AppError('Produto não encontrado.', 404, 'not_found');
  await db().run('DELETE FROM product_images WHERE product_id = ?', [productId]);
  await db().run('UPDATE products SET image_url = NULL, updated_at = ? WHERE id = ?', [nowIso(), productId]);
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'product.image_removed', target: productId });
}

export async function getProductImage(productId: string): Promise<{ mime: string; data: string } | undefined> {
  return db().first<{ mime: string; data: string }>('SELECT mime, data FROM product_images WHERE product_id = ?', [productId]);
}

/* ----------------------------- Ofertas ----------------------------- */

export type OfferRow = PaymentLinkRow & { original: boolean; paid_count: number };

/** Oferta original (link do produto) seguida das ofertas extras. */
export async function listOffers(product: ProductRow): Promise<OfferRow[]> {
  const rows = await db().all<PaymentLinkRow & { paid_count: number }>(
    `SELECT l.*, (SELECT COUNT(*) FROM payments p WHERE p.payment_link_id = l.id AND p.status = 'paid') AS paid_count
       FROM payment_links l
      WHERE l.id = ? OR l.id IN (SELECT link_id FROM product_offers WHERE product_id = ?)
      ORDER BY l.created_at`,
    [product.link_id, product.id],
  );
  return rows.map((r) => ({ ...r, original: r.id === product.link_id }));
}

export async function createOffer(merchantId: string, productId: string, name: string, priceRaw: string, actorId: string): Promise<string> {
  const product = await getProduct(merchantId, productId);
  if (!product) throw new AppError('Produto não encontrado.', 404, 'not_found');
  const clean = name.trim();
  if (clean.length < 2 || clean.length > 100) throw new AppError('Nome da oferta inválido (2 a 100 caracteres).', 400, 'invalid_offer');
  const price = assertAmountCents(parseBRL(priceRaw));
  const id = newId('lnk');
  const now = nowIso();
  await db().run(
    'INSERT INTO payment_links (id, merchant_id, name, description, amount_cents, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)',
    [id, merchantId, product.name, clean, price, now],
  );
  await db().run('INSERT INTO product_offers (link_id, product_id, created_at) VALUES (?, ?, ?)', [id, productId, now]);
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'product.offer_created', target: id, details: { productId } });
  return id;
}

export async function setOfferActive(merchantId: string, productId: string, linkId: string, active: boolean, actorId: string): Promise<void> {
  const owned = await db().first<{ link_id: string }>(
    `SELECT o.link_id FROM product_offers o JOIN products p ON p.id = o.product_id WHERE o.link_id = ? AND p.id = ? AND p.merchant_id = ?`,
    [linkId, productId, merchantId],
  );
  if (!owned) throw new AppError('Só ofertas extras podem ser pausadas aqui. A oferta original segue o status do produto.', 400, 'invalid_offer');
  await db().run('UPDATE payment_links SET active = ? WHERE id = ?', [active ? 1 : 0, linkId]);
  await audit({ merchantId, actorType: 'merchant', actorId, action: active ? 'product.offer_activated' : 'product.offer_paused', target: linkId });
}

/** Nome da oferta mostrado no painel: a descrição do link guarda o nome nas ofertas extras. */
export function offerLabel(o: OfferRow): string {
  return o.original ? 'Oferta original' : o.description || 'Oferta';
}

/* ----------------------------- Visão geral ----------------------------- */

export type Readiness = { key: string; label: string; detail: string; ok: boolean; href: string };

export function readiness(product: ProductRow, s: ProductSettings, base: string): Readiness[] {
  const deliveryOk = s.delivery === 'physical' || s.delivery === 'email' ? true : !!product.access_url;
  return [
    {
      key: 'produto',
      label: 'Produto',
      detail: [product.name, s.category, product.image_url ? 'com imagem' : 'sem imagem'].filter(Boolean).join(', '),
      ok: !!product.description && !!product.image_url,
      href: `${base}/produto`,
    },
    { key: 'pagamento', label: 'Pagamento', detail: 'Brasil, Pix à vista', ok: true, href: `${base}/pagamento` },
    {
      key: 'entrega',
      label: 'Entrega',
      detail: DELIVERY_LABELS[s.delivery].title + (s.delivery === 'external' && !product.access_url ? ' (falta o link)' : ''),
      ok: deliveryOk,
      href: `${base}/entrega`,
    },
    { key: 'suporte', label: 'Suporte', detail: s.support_email ?? 'Informe um e-mail de suporte', ok: !!s.support_email, href: `${base}/entrega` },
    { key: 'pagina', label: 'Página de vendas', detail: s.sales_page_url ?? 'Opcional', ok: !!s.sales_page_url, href: `${base}/entrega` },
  ];
}

/* ----------------------------- Campos do produto ----------------------------- */

export type CorePatch = Partial<{
  name: string;
  description: string | null;
  price_cents: number;
  access_url: string | null;
  access_note: string | null;
  kind: ProductRow['kind'];
  shipping_cents: number;
  stock: number | null;
  sku: string | null;
  weight_grams: number | null;
}>;

/** Atualiza campos do produto e mantém o link principal (oferta original) em sincronia. */
export async function updateProductCore(merchantId: string, productId: string, patch: CorePatch, actorId: string): Promise<void> {
  const product = await getProduct(merchantId, productId);
  if (!product) throw new AppError('Produto não encontrado.', 404, 'not_found');
  if (patch.name !== undefined) {
    patch.name = patch.name.trim();
    if (patch.name.length < 2 || patch.name.length > 100) throw new AppError('Nome do produto inválido (2 a 100 caracteres).', 400, 'invalid_product');
  }
  if (patch.price_cents !== undefined) assertAmountCents(patch.price_cents);
  const keys = Object.keys(patch) as (keyof CorePatch)[];
  if (!keys.length) return;
  await db().run(
    `UPDATE products SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ? AND merchant_id = ?`,
    [...keys.map((k) => patch[k] ?? null), nowIso(), productId, merchantId],
  );
  const next = { ...product, ...patch };
  await db().run('UPDATE payment_links SET name = ?, description = ?, amount_cents = ? WHERE id = ?', [
    next.name,
    next.description?.slice(0, 300) ?? null,
    next.price_cents,
    product.link_id,
  ]);
  // O nome do produto aparece também nas ofertas extras.
  if (patch.name !== undefined) {
    await db().run('UPDATE payment_links SET name = ? WHERE id IN (SELECT link_id FROM product_offers WHERE product_id = ?)', [next.name, productId]);
  }
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'product.updated', target: productId, details: { fields: keys } });
}

/** Produtos e links da loja para escolher como upsell. */
export async function upsellChoices(merchantId: string, exceptProductId: string): Promise<{ id: string; label: string }[]> {
  const rows = await db().all<{ id: string; name: string; description: string | null; amount_cents: number; product_id: string | null; is_offer: number }>(
    `SELECT l.id, l.name, l.description, l.amount_cents,
            COALESCE(p.id, o.product_id) AS product_id, CASE WHEN o.link_id IS NULL THEN 0 ELSE 1 END AS is_offer
       FROM payment_links l
       LEFT JOIN products p ON p.link_id = l.id
       LEFT JOIN product_offers o ON o.link_id = l.id
      WHERE l.merchant_id = ? AND l.active = 1
      ORDER BY l.created_at DESC LIMIT 100`,
    [merchantId],
  );
  return rows
    .filter((r) => r.product_id !== exceptProductId)
    .map((r) => ({ id: r.id, label: `${r.name}${r.is_offer && r.description ? ` · ${r.description}` : ''} · R$ ${(r.amount_cents / 100).toFixed(2).replace('.', ',')}` }));
}
