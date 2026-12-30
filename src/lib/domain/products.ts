import { db } from '../db';
import { seal } from '../vault';
import { AppError, assertAmountCents, newId, nowIso, parseBRL } from '../util';
import { UF_LIST } from '../uf';
import { audit } from './audit';
import { assertApproved } from './users';
import type { MerchantRow } from '../types';

/**
 * Produtos físicos e digitais. Cada produto cria e mantém um link de pagamento próprio,
 * então herda o checkout do Athenys (/l/<link>), com order bump, cupom, pixels e personalização.
 */

export type ProductKind = 'digital' | 'physical';

export interface ProductRow {
  id: string;
  merchant_id: string;
  link_id: string;
  kind: ProductKind;
  name: string;
  description: string | null;
  price_cents: number;
  image_url: string | null;
  access_url: string | null;
  access_note: string | null;
  sku: string | null;
  stock: number | null;
  shipping_cents: number;
  weight_grams: number | null;
  active: number;
  created_at: string;
  updated_at: string;
}

export interface ShippingRow {
  payment_id: string;
  merchant_id: string;
  product_id: string;
  phone: string | null;
  zip: string;
  street: string;
  number: string;
  complement: string | null;
  district: string;
  city: string;
  state: string;
  status: 'pending' | 'shipped' | 'delivered';
  tracking_code: string | null;
  shipped_at: string | null;
  created_at: string;
}

/** Campos do formulário, como texto (vindos de FormData). */
export type ProductInput = {
  kind: string;
  name: string;
  description?: string;
  price: string;
  imageUrl?: string;
  accessUrl?: string;
  accessNote?: string;
  sku?: string;
  stock?: string;
  shipping?: string;
  weight?: string;
};

export const PRODUCT_KIND_LABELS: Record<ProductKind, string> = { digital: 'Digital', physical: 'Físico' };

function cleanUrl(raw: string | undefined, label: string): string | null {
  const v = (raw ?? '').trim();
  if (!v) return null;
  let url: URL;
  try {
    url = new URL(v);
  } catch {
    throw new AppError(`${label}: informe um endereço completo, começando com https://`, 400, 'invalid_product');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new AppError(`${label}: use um endereço http(s).`, 400, 'invalid_product');
  }
  return url.toString().slice(0, 500);
}

function cleanInt(raw: string | undefined, label: string, max: number): number | null {
  const v = (raw ?? '').trim();
  if (!v) return null;
  if (!/^\d+$/.test(v) || Number(v) > max) throw new AppError(`${label} inválido.`, 400, 'invalid_product');
  return Number(v);
}

export function cleanProductInput(input: ProductInput) {
  const kind = input.kind === 'physical' ? 'physical' : input.kind === 'digital' ? 'digital' : null;
  if (!kind) throw new AppError('Escolha se o produto é físico ou digital.', 400, 'invalid_product');
  const name = input.name.trim();
  if (name.length < 2 || name.length > 100) throw new AppError('Nome do produto inválido (2 a 100 caracteres).', 400, 'invalid_product');
  const priceCents = assertAmountCents(parseBRL(input.price));
  const base = {
    kind,
    name,
    description: (input.description ?? '').trim().slice(0, 600) || null,
    price_cents: priceCents,
    image_url: cleanUrl(input.imageUrl, 'Imagem'),
  };
  if (kind === 'digital') {
    return {
      ...base,
      access_url: cleanUrl(input.accessUrl, 'Link de acesso'),
      access_note: (input.accessNote ?? '').trim().slice(0, 400) || null,
      sku: null,
      stock: null,
      shipping_cents: 0,
      weight_grams: null,
    };
  }
  const shipping = (input.shipping ?? '').trim();
  const shippingCents = shipping ? parseBRL(shipping) : 0;
  if (!Number.isInteger(shippingCents) || shippingCents < 0 || shippingCents > 100_000) {
    throw new AppError('Frete inválido (até R$ 1.000,00).', 400, 'invalid_product');
  }
  return {
    ...base,
    access_url: null,
    access_note: null,
    sku: (input.sku ?? '').trim().slice(0, 40) || null,
    stock: cleanInt(input.stock, 'Estoque', 1_000_000),
    shipping_cents: shippingCents,
    weight_grams: cleanInt(input.weight, 'Peso', 100_000),
  };
}

async function loadApprovedMerchant(merchantId: string): Promise<MerchantRow> {
  const merchant = await db().first<MerchantRow>('SELECT * FROM merchants WHERE id = ?', [merchantId]);
  if (!merchant) throw new AppError('Loja não encontrada.', 404, 'not_found');
  assertApproved(merchant);
  return merchant;
}

export async function createProduct(merchantId: string, input: ProductInput, actorId: string): Promise<ProductRow> {
  await loadApprovedMerchant(merchantId);
  const p = cleanProductInput(input);
  const now = nowIso();
  const linkId = newId('lnk');
  const id = newId('prd');
  await db().run(
    'INSERT INTO payment_links (id, merchant_id, name, description, amount_cents, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)',
    [linkId, merchantId, p.name, p.description?.slice(0, 300) ?? null, p.price_cents, now],
  );
  await db().run(
    `INSERT INTO products (id, merchant_id, link_id, kind, name, description, price_cents, image_url, access_url, access_note,
       sku, stock, shipping_cents, weight_grams, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    [id, merchantId, linkId, p.kind, p.name, p.description, p.price_cents, p.image_url, p.access_url, p.access_note,
      p.sku, p.stock, p.shipping_cents, p.weight_grams, now, now],
  );
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'product.created', target: id, details: { kind: p.kind } });
  return (await getProduct(merchantId, id))!;
}

export async function updateProduct(merchantId: string, id: string, input: ProductInput, actorId: string): Promise<void> {
  const current = await getProduct(merchantId, id);
  if (!current) throw new AppError('Produto não encontrado.', 404, 'not_found');
  // O tipo não muda depois de criado: pedidos antigos dependem dele.
  const p = cleanProductInput({ ...input, kind: current.kind });
  const now = nowIso();
  await db().run(
    `UPDATE products SET name = ?, description = ?, price_cents = ?, image_url = ?, access_url = ?, access_note = ?,
       sku = ?, stock = ?, shipping_cents = ?, weight_grams = ?, updated_at = ? WHERE id = ? AND merchant_id = ?`,
    [p.name, p.description, p.price_cents, p.image_url, p.access_url, p.access_note, p.sku, p.stock, p.shipping_cents,
      p.weight_grams, now, id, merchantId],
  );
  await db().run('UPDATE payment_links SET name = ?, description = ?, amount_cents = ? WHERE id = ? AND merchant_id = ?', [
    p.name,
    p.description?.slice(0, 300) ?? null,
    p.price_cents,
    current.link_id,
    merchantId,
  ]);
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'product.updated', target: id });
}

export async function setProductActive(merchantId: string, id: string, active: boolean, actorId: string): Promise<void> {
  const current = await getProduct(merchantId, id);
  if (!current) throw new AppError('Produto não encontrado.', 404, 'not_found');
  await db().run('UPDATE products SET active = ?, updated_at = ? WHERE id = ?', [active ? 1 : 0, nowIso(), id]);
  await db().run('UPDATE payment_links SET active = ? WHERE id = ?', [active ? 1 : 0, current.link_id]);
  await audit({ merchantId, actorType: 'merchant', actorId, action: active ? 'product.activated' : 'product.deactivated', target: id });
}

export async function getProduct(merchantId: string, id: string): Promise<ProductRow | undefined> {
  return db().first<ProductRow>('SELECT * FROM products WHERE id = ? AND merchant_id = ?', [id, merchantId]);
}

export async function listProducts(merchantId: string): Promise<ProductRow[]> {
  return db().all<ProductRow>('SELECT * FROM products WHERE merchant_id = ? ORDER BY created_at DESC', [merchantId]);
}

/** Produto de um link: o link principal do produto ou o de uma oferta extra. */
export async function getProductByLink(linkId: string): Promise<ProductRow | undefined> {
  return db().first<ProductRow>(
    `SELECT * FROM products WHERE link_id = ?
     UNION ALL
     SELECT p.* FROM products p JOIN product_offers o ON o.product_id = p.id WHERE o.link_id = ?
     LIMIT 1`,
    [linkId, linkId],
  );
}

/** IDs dos links que pertencem a produtos (para marcar na aba Links). */
export async function productLinkIds(merchantId: string): Promise<Set<string>> {
  const rows = await db().all<{ link_id: string }>(
    `SELECT link_id FROM products WHERE merchant_id = ?
     UNION SELECT o.link_id FROM product_offers o JOIN products p ON p.id = o.product_id WHERE p.merchant_id = ?`,
    [merchantId, merchantId],
  );
  return new Set(rows.map((r) => r.link_id));
}

export function isSoldOut(p: ProductRow): boolean {
  return p.kind === 'physical' && p.stock !== null && p.stock <= 0;
}

export type ShippingInput = {
  phone: string;
  zip: string;
  street: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  state: string;
};

export function cleanShippingInput(input: ShippingInput) {
  const req = (v: string, label: string, max: number) => {
    const t = v.trim();
    if (!t) throw new AppError(`Informe ${label} para a entrega.`, 400, 'invalid_shipping');
    return t.slice(0, max);
  };
  const zip = input.zip.replace(/\D/g, '');
  if (zip.length !== 8) throw new AppError('CEP inválido.', 400, 'invalid_shipping');
  const state = input.state.trim().toUpperCase();
  if (!UF_LIST.includes(state)) throw new AppError('UF inválida.', 400, 'invalid_shipping');
  const phone = input.phone.replace(/\D/g, '');
  if (phone && (phone.length < 10 || phone.length > 13)) throw new AppError('Telefone inválido.', 400, 'invalid_shipping');
  return {
    phone: phone || null,
    zip,
    street: req(input.street, 'a rua', 120),
    number: req(input.number, 'o número', 12),
    complement: input.complement.trim().slice(0, 60) || null,
    district: req(input.district, 'o bairro', 80),
    city: req(input.city, 'a cidade', 80),
    state,
  };
}

export async function saveShipping(paymentId: string, product: ProductRow, input: ReturnType<typeof cleanShippingInput>): Promise<void> {
  await db().run(
    `INSERT INTO order_shipping (payment_id, merchant_id, product_id, phone, zip, street, number, complement, district, city, state, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
    [paymentId, product.merchant_id, product.id, seal(input.phone, 'phone'), input.zip, seal(input.street, 'street'), seal(input.number, 'number'), seal(input.complement, 'complement'),
      input.district, input.city, input.state, nowIso()],
  );
}

export async function getShipping(paymentId: string): Promise<ShippingRow | undefined> {
  return db().first<ShippingRow>('SELECT * FROM order_shipping WHERE payment_id = ?', [paymentId]);
}

export type ShippingOrder = ShippingRow & {
  product_name: string;
  customer_name: string;
  customer_email: string | null;
  amount_cents: number;
  paid_at: string | null;
  photo: string | null;
  quantity: number | null;
  variant: string | null;
  shipping_method: string | null;
  shipping_deadline: string | null;
};

/** Pedidos físicos pagos, mais recentes primeiro. */
export async function listPaidShippingOrders(merchantId: string, limit = 50): Promise<ShippingOrder[]> {
  const rows = await db().all<ShippingOrder & { options: string | null }>(
    `SELECT s.*, pr.name AS product_name, p.customer_name, p.customer_email, p.amount_cents, p.paid_at,
            pr.image_url AS photo, i.quantity, i.variant, i.shipping_method, i.shipping_deadline, o.options
       FROM order_shipping s
       JOIN payments p ON p.id = s.payment_id
       JOIN products pr ON pr.id = s.product_id
       LEFT JOIN order_items i ON i.payment_id = s.payment_id
       LEFT JOIN product_options o ON o.product_id = s.product_id
      WHERE s.merchant_id = ? AND p.status = 'paid'
      ORDER BY (s.status = 'pending') DESC, p.paid_at DESC
      LIMIT ?`,
    [merchantId, limit],
  );
  return rows.map(({ options, ...o }) => ({ ...o, photo: variantPhoto(options, o.variant) ?? o.photo }));
}

/** Foto da cor (ou modelo) comprada, para ninguém separar o item errado. */
function variantPhoto(options: string | null, variant: string | null): string | null {
  if (!options || !variant) return null;
  const labels = variant.split(' / ');
  const list = JSON.parse(options) as { values: { label: string; photo: string | null }[] }[];
  return list.map((o, i) => o.values.find((v) => v.label === labels[i])?.photo).find(Boolean) ?? null;
}

export async function markShipped(merchantId: string, paymentId: string, trackingCode: string, actorId: string): Promise<void> {
  const code = trackingCode.trim().slice(0, 40) || null;
  const result = await db().run(
    `UPDATE order_shipping SET status = 'shipped', tracking_code = ?, shipped_at = ? WHERE payment_id = ? AND merchant_id = ?`,
    [code, nowIso(), paymentId, merchantId],
  );
  if (result.changes === 0) throw new AppError('Pedido não encontrado.', 404, 'not_found');
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'order.shipped', target: paymentId });
}

/** Chamado quando uma cobrança é paga: baixa do estoque as unidades compradas, no produto e na variação, se controlarem estoque. */
export async function onProductPaymentPaid(paymentLinkId: string | null, paymentId: string): Promise<void> {
  if (!paymentLinkId) return;
  const [product, item] = await Promise.all([
    getProductByLink(paymentLinkId),
    db().first<{ quantity: number; variant: string | null }>('SELECT quantity, variant FROM order_items WHERE payment_id = ?', [paymentId]),
  ]);
  if (!product) return;
  const units = item?.quantity ?? 1;
  await Promise.all([
    db().run('UPDATE products SET stock = MAX(stock - ?, 0) WHERE id = ? AND stock IS NOT NULL', [units, product.id]),
    item?.variant
      ? db().run('UPDATE product_variants SET stock = MAX(stock - ?, 0) WHERE product_id = ? AND label = ? AND stock IS NOT NULL', [units, product.id, item.variant])
      : null,
  ]);
}
