import { db } from '../db';
import { AppError, newId, nowIso, parseBRL } from '../util';
import {
  PHYSICAL_LIMITS as LIMITS,
  combinations,
  deadlineLabel,
  isOfferSoldOut,
  maxQuantity,
  quoteShipping,
  variantLabel,
  type OrderRoute,
  type PhysicalOffer,
  type ProductOption,
  type ShippingMethod,
  type ShippingSetup,
  type Variant,
} from '../physical';
import { audit } from './audit';
import { findCity } from './cities';
import { parseImage } from './images';
import { getProduct, type ProductRow } from './products';

/** Produto físico: fotos, variações com estoque, opções de frete e o item de cada pedido. */

async function ownProduct(merchantId: string, productId: string): Promise<ProductRow> {
  const product = await getProduct(merchantId, productId);
  if (!product) throw new AppError('Produto não encontrado.', 404, 'not_found');
  return product;
}

/* ----------------------------- Fotos ----------------------------- */

export type PhotoRow = { id: string; url: string };

const LEGACY = 'capa';

/** Fotos em ordem. A imagem antiga do produto, de antes da galeria, aparece como primeira. */
export async function listPhotos(product: ProductRow): Promise<PhotoRow[]> {
  const rows = await db().all<PhotoRow>('SELECT id, url FROM product_photos WHERE product_id = ? ORDER BY position, created_at', [product.id]);
  if (product.image_url && !rows.some((r) => r.url === product.image_url)) return [{ id: LEGACY, url: product.image_url }, ...rows];
  return rows;
}

/** Grava a ordem das fotos e deixa a primeira como imagem do produto (lista, avisos e integrações). */
async function applyOrder(product: ProductRow, photos: PhotoRow[]): Promise<PhotoRow[]> {
  const list = photos.map((p) => (p.id === LEGACY ? { ...p, id: newId('pht'), legacy: true } : { ...p, legacy: false }));
  const old = list.find((p) => p.legacy);
  if (old) await db().run('INSERT INTO product_photos (id, product_id, url, position, created_at) VALUES (?, ?, ?, 0, ?)', [old.id, product.id, old.url, nowIso()]);
  const cover = list[0]?.url ?? null;
  await Promise.all([
    list.length
      ? db().run(
          `UPDATE product_photos SET position = (SELECT key FROM json_each(?) j WHERE j.value = product_photos.id)
            WHERE product_id = ? AND id IN (SELECT value FROM json_each(?))`,
          [JSON.stringify(list.map((p) => p.id)), product.id, JSON.stringify(list.map((p) => p.id))],
        )
      : null,
    cover === product.image_url ? null : db().run('UPDATE products SET image_url = ?, updated_at = ? WHERE id = ?', [cover, nowIso(), product.id]),
  ]);
  return list.map(({ id, url }) => ({ id, url }));
}

export async function addPhoto(merchantId: string, productId: string, dataUrl: string, actorId: string): Promise<PhotoRow[]> {
  const product = await ownProduct(merchantId, productId);
  const img = parseImage(dataUrl);
  const photos = await listPhotos(product);
  if (photos.length >= LIMITS.photos) throw new AppError(`O produto já tem ${LIMITS.photos} fotos. Tire uma para colocar outra.`, 400, 'too_many_photos');
  const id = newId('pht');
  const url = `/api/public/produto-foto/${id}`;
  await db().run('INSERT INTO product_photos (id, product_id, url, mime, data, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    id, productId, url, img.mime, img.data, photos.length, nowIso(),
  ]);
  const next = await applyOrder(product, [...photos, { id, url }]);
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'product.photo_added', target: productId });
  return next;
}

export async function removePhoto(merchantId: string, productId: string, photoId: string, actorId: string): Promise<PhotoRow[]> {
  const product = await ownProduct(merchantId, productId);
  const photos = await listPhotos(product);
  const gone = photos.find((p) => p.id === photoId);
  if (!gone) return photos;
  await db().run('DELETE FROM product_photos WHERE id = ? AND product_id = ?', [photoId, productId]);
  const next = await applyOrder(product, photos.filter((p) => p !== gone));
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'product.photo_removed', target: productId });
  return next;
}

export async function orderPhotos(merchantId: string, productId: string, ids: string[], actorId: string): Promise<PhotoRow[]> {
  const product = await ownProduct(merchantId, productId);
  const photos = await listPhotos(product);
  const rank = (p: PhotoRow) => (ids.includes(p.id) ? ids.indexOf(p.id) : ids.length);
  const next = await applyOrder(product, [...photos].sort((a, b) => rank(a) - rank(b)));
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'product.photos_ordered', target: productId });
  return next;
}

export async function getPhotoFile(id: string): Promise<{ mime: string; data: string } | undefined> {
  return db().first<{ mime: string; data: string }>('SELECT mime, data FROM product_photos WHERE id = ? AND data IS NOT NULL', [id]);
}

/* ----------------------------- Variações ----------------------------- */

function parseOptions(raw: string | undefined): ProductOption[] {
  if (!raw) return [];
  try {
    return cleanOptions(JSON.parse(raw));
  } catch {
    return [];
  }
}

/** " / " separa as opções no nome da variação, então não pode aparecer dentro de um valor. */
const cleanLabel = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').replace(/ \/ /g, '/').slice(0, max).trim() : '');

export function cleanOptions(raw: unknown): ProductOption[] {
  const list = Array.isArray(raw) ? raw : [];
  if (list.length > LIMITS.options) throw new AppError(`Use no máximo ${LIMITS.options} tipos de opção, como Cor e Tamanho.`, 400, 'invalid_options');
  const options = list.map((o) => {
    const name = cleanLabel(o?.name, 30);
    if (!name) throw new AppError('Dê um nome para cada opção, como Cor ou Tamanho.', 400, 'invalid_options');
    const values = (Array.isArray(o.values) ? o.values : [])
      .map((v: { label?: unknown; photo?: unknown }) => ({ label: cleanLabel(v?.label, 40), photo: typeof v?.photo === 'string' && v.photo ? v.photo.slice(0, 500) : null }))
      .filter((v: { label: string }) => v.label);
    if (!values.length) throw new AppError(`Coloque pelo menos um valor em ${name}.`, 400, 'invalid_options');
    if (values.length > LIMITS.values) throw new AppError(`${name}: use no máximo ${LIMITS.values} valores.`, 400, 'invalid_options');
    if (new Set(values.map((v: { label: string }) => v.label.toLowerCase())).size !== values.length) throw new AppError(`${name}: há valores repetidos.`, 400, 'invalid_options');
    return { name, values };
  });
  if (options.length === 2 && options[0].name.toLowerCase() === options[1].name.toLowerCase()) throw new AppError('As duas opções têm o mesmo nome.', 400, 'invalid_options');
  if (combinations(options).length > LIMITS.variants) throw new AppError(`São combinações demais (máximo ${LIMITS.variants}).`, 400, 'invalid_options');
  return options;
}

/**
 * Salva as opções e o estoque das combinações. `stock` traz só o que a pessoa mudou:
 * assim, uma venda feita com a página aberta não tem a baixa desfeita.
 */
export async function saveOptions(merchantId: string, productId: string, raw: unknown, stock: Record<string, string>, actorId: string): Promise<void> {
  const product = await ownProduct(merchantId, productId);
  const photos = new Set((await listPhotos(product)).map((p) => p.url));
  const options = cleanOptions(raw).map((o) => ({ ...o, values: o.values.map((v) => ({ ...v, photo: v.photo && photos.has(v.photo) ? v.photo : null })) }));
  const labels = combinations(options);
  const changed = Object.entries(stock)
    .filter(([label]) => labels.includes(label))
    .map(([label, v]) => {
      const t = String(v).trim();
      if (t && (!/^\d+$/.test(t) || Number(t) > 1_000_000)) throw new AppError(`Estoque de ${label} inválido.`, 400, 'invalid_options');
      return { label, stock: t ? Number(t) : null };
    });
  const json = JSON.stringify(labels);
  await db().run(
    `INSERT INTO product_options (product_id, options, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(product_id) DO UPDATE SET options = excluded.options, updated_at = excluded.updated_at`,
    [productId, JSON.stringify(options), nowIso()],
  );
  await db().run('DELETE FROM product_variants WHERE product_id = ? AND label NOT IN (SELECT value FROM json_each(?))', [productId, json]);
  await db().run('INSERT OR IGNORE INTO product_variants (product_id, label, stock) SELECT ?, value, NULL FROM json_each(?)', [productId, json]);
  if (changed.length) {
    await db().run(
      `INSERT INTO product_variants (product_id, label, stock)
         SELECT ?, json_extract(value, '$.label'), json_extract(value, '$.stock') FROM json_each(?) WHERE true
       ON CONFLICT(product_id, label) DO UPDATE SET stock = excluded.stock`,
      [productId, JSON.stringify(changed)],
    );
  }
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'product.options_updated', target: productId, details: { variants: labels.length } });
}

export async function getOptions(productId: string): Promise<{ options: ProductOption[]; variants: Variant[] }> {
  const [row, rows] = await Promise.all([
    db().first<{ options: string }>('SELECT options FROM product_options WHERE product_id = ?', [productId]),
    db().all<Variant>('SELECT label, stock FROM product_variants WHERE product_id = ?', [productId]),
  ]);
  const options = parseOptions(row?.options);
  const stock = new Map(rows.map((r) => [r.label, r.stock]));
  return { options, variants: combinations(options).map((label) => ({ label, stock: stock.get(label) ?? null })) };
}

/* ----------------------------- Frete ----------------------------- */

export type ShippingInput = { name: string; price: string; minDays: string; maxDays: string };

export function cleanShippingSetup(rows: ShippingInput[], freeFrom: string, origin = { city: '', uf: '' }): ShippingSetup {
  const days = (raw: string, name: string) => {
    const t = String(raw ?? '').trim();
    if (!t) return null;
    if (!/^\d+$/.test(t) || Number(t) < 1 || Number(t) > 120) throw new AppError(`${name}: use um prazo de 1 a 120 dias úteis.`, 400, 'invalid_shipping');
    return Number(t);
  };
  if (!rows.length) throw new AppError('Deixe pelo menos uma opção de frete.', 400, 'invalid_shipping');
  if (rows.length > LIMITS.methods) throw new AppError(`Use no máximo ${LIMITS.methods} opções de frete.`, 400, 'invalid_shipping');
  const methods = rows.map((r, i): ShippingMethod => {
    const name = String(r.name ?? '').trim().slice(0, 40);
    if (!name) throw new AppError('Dê um nome para cada opção de frete.', 400, 'invalid_shipping');
    const price = String(r.price ?? '').trim();
    const cents = price ? parseBRL(price) : 0;
    if (!Number.isInteger(cents) || cents < 0 || cents > 100_000) throw new AppError(`${name}: frete inválido (até R$ 1.000,00).`, 400, 'invalid_shipping');
    const minDays = days(r.minDays, name);
    const maxDays = days(r.maxDays, name);
    if (minDays !== null && maxDays !== null && minDays > maxDays) throw new AppError(`${name}: o prazo mínimo é maior que o máximo.`, 400, 'invalid_shipping');
    return { id: `f${i + 1}`, name, cents, minDays, maxDays };
  });
  const free = freeFrom.trim() ? parseBRL(freeFrom) : null;
  if (free !== null && (!Number.isInteger(free) || free < 100)) throw new AppError('Frete grátis: informe um valor a partir de R$ 1,00.', 400, 'invalid_shipping');
  const city = origin.city.trim();
  const from = findCity(city, origin.uf);
  if (city && !from) throw new AppError('Não achamos a cidade de saída. Confira o nome e a UF.', 400, 'invalid_shipping');
  return { methods, freeFromCents: free, origin: from && { city: from.city, uf: from.uf } };
}

export async function saveShippingSetup(merchantId: string, productId: string, setup: ShippingSetup, actorId: string): Promise<void> {
  await ownProduct(merchantId, productId);
  const now = nowIso();
  await Promise.all([
    db().run(
      `INSERT INTO product_shipping (product_id, methods, free_from_cents, origin_city, origin_state, updated_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(product_id) DO UPDATE SET methods = excluded.methods, free_from_cents = excluded.free_from_cents,
         origin_city = excluded.origin_city, origin_state = excluded.origin_state, updated_at = excluded.updated_at`,
      [productId, JSON.stringify(setup.methods), setup.freeFromCents, setup.origin?.city ?? null, setup.origin?.uf ?? null, now],
    ),
    // O frete fixo do produto acompanha a opção mais barata.
    db().run('UPDATE products SET shipping_cents = ?, updated_at = ? WHERE id = ?', [Math.min(...setup.methods.map((m) => m.cents)), now, productId]),
  ]);
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'product.shipping_updated', target: productId });
}

export async function getShippingSetup(product: Pick<ProductRow, 'id' | 'shipping_cents'>): Promise<ShippingSetup> {
  const row = await db().first<{ methods: string; free_from_cents: number | null; origin_city: string | null; origin_state: string | null }>(
    'SELECT methods, free_from_cents, origin_city, origin_state FROM product_shipping WHERE product_id = ?',
    [product.id],
  );
  if (row) {
    return {
      methods: JSON.parse(row.methods) as ShippingMethod[],
      freeFromCents: row.free_from_cents,
      origin: row.origin_city && row.origin_state ? { city: row.origin_city, uf: row.origin_state } : null,
    };
  }
  return { methods: [{ id: 'f1', name: 'Entrega padrão', cents: product.shipping_cents, minDays: null, maxDays: null }], freeFromCents: null, origin: null };
}

/* ----------------------------- Checkout e pedido ----------------------------- */

/** Dados do produto físico para o checkout. `linkPhoto` é a foto própria do link, que vem na frente. */
export async function loadPhysicalOffer(product: ProductRow, linkPhoto: string | null = null): Promise<PhysicalOffer> {
  const [photos, { options, variants }, shipping] = await Promise.all([listPhotos(product), getOptions(product.id), getShippingSetup(product)]);
  const urls = photos.map((p) => p.url);
  return {
    photos: linkPhoto ? [linkPhoto, ...urls.filter((u) => u !== linkPhoto)] : urls,
    options: options.map((o) => ({ ...o, values: o.values.map((v) => ({ ...v, photo: v.photo && urls.includes(v.photo) ? v.photo : null })) })),
    variants,
    shipping,
    stock: product.stock,
  };
}

export type ItemChoice = { quantity: number; variant: string | null; method: ShippingMethod };

/** Confere no servidor o que o comprador escolheu: variação, quantidade em estoque e frete. */
export function chooseItem(offer: PhysicalOffer, input: { quantity: string; values: string[]; method: string }, subtotal: (quantity: number) => number): ItemChoice {
  if (isOfferSoldOut(offer)) throw new AppError('Produto esgotado.', 400, 'sold_out');
  const quantity = input.quantity.trim() ? Number(input.quantity) : 1;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > LIMITS.quantity) throw new AppError(`Escolha de 1 a ${LIMITS.quantity} unidades.`, 400, 'invalid_quantity');
  let variant: string | null = null;
  if (offer.options.length) {
    const missing = offer.options.find((o, i) => !o.values.some((v) => v.label === input.values[i]));
    if (missing) throw new AppError(`Escolha uma opção de ${missing.name}.`, 400, 'invalid_variant');
    variant = variantLabel(input.values.slice(0, offer.options.length));
  }
  const max = maxQuantity(offer, variant);
  if (max === 0) throw new AppError(`${variant ?? 'Produto'} está esgotado.`, 400, 'sold_out');
  if (quantity > max) throw new AppError(`Só temos ${max} ${max === 1 ? 'unidade' : 'unidades'}${variant ? ` de ${variant}` : ''} em estoque.`, 400, 'low_stock');
  const methods = quoteShipping(offer.shipping, subtotal(quantity));
  const method = input.method ? methods.find((m) => m.id === input.method) : methods[0];
  if (!method) throw new AppError('Escolha uma opção de frete.', 400, 'invalid_shipping');
  return { quantity, variant, method };
}

export type OrderItemRow = {
  payment_id: string;
  product_id: string;
  quantity: number;
  variant: string | null;
  unit_cents: number;
  shipping_method: string | null;
  shipping_deadline: string | null;
  shipping_cents: number;
  created_at: string;
};

export async function saveOrderItem(paymentId: string, productId: string, unitCents: number, item: ItemChoice): Promise<void> {
  await db().run(
    `INSERT INTO order_items (payment_id, product_id, quantity, variant, unit_cents, shipping_method, shipping_deadline, shipping_cents, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [paymentId, productId, item.quantity, item.variant, unitCents, item.method.name, deadlineLabel(item.method), item.method.cents, nowIso()],
  );
}

export async function getOrderItem(paymentId: string): Promise<OrderItemRow | undefined> {
  return db().first<OrderItemRow>('SELECT * FROM order_items WHERE payment_id = ?', [paymentId]);
}

/** Rota do pedido no mapa: da cidade do produto (ou do cadastro da loja) até a do comprador. */
export async function getOrderRoute(paymentId: string): Promise<OrderRoute> {
  const r = await db().first<Record<'city' | 'state' | 'origin_city' | 'origin_state' | 'store_city' | 'store_state' | 'shipping_method' | 'shipping_deadline', string | null>>(
    `SELECT s.city, s.state, ps.origin_city, ps.origin_state, mp.city AS store_city, mp.state AS store_state, i.shipping_method, i.shipping_deadline
     FROM order_shipping s
     LEFT JOIN product_shipping ps ON ps.product_id = s.product_id
     LEFT JOIN merchant_profiles mp ON mp.merchant_id = s.merchant_id
     LEFT JOIN order_items i ON i.payment_id = s.payment_id
     WHERE s.payment_id = ?`,
    [paymentId],
  );
  if (!r) return { from: null, to: null, delivery: null };
  return {
    from: r.origin_city ? findCity(r.origin_city, r.origin_state) : findCity(r.store_city, r.store_state),
    to: findCity(r.city, r.state),
    delivery: [r.shipping_method, r.shipping_deadline].filter(Boolean).join(', ') || null,
  };
}
