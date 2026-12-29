/**
 * Checkout criado pela API: o que a loja envia, já conferido. Só no servidor: no navegador, use apenas os tipos.
 * Em cada grupo de dados, ou a Athenys pede o que faltar, ou a loja já pediu e o comprador não vê a pergunta.
 */
import { readBuyer, type Ask, type AskGroup, type Buyer } from './handoff';
import { deadlineLabel, type ShippingMethod } from './physical';
import { AppError, assertAmountCents, isValidEmail } from './util';

export type CheckoutItem = { name: string; details: string | null; image: string | null; cents: number; quantity: number };

export type CheckoutOrder = {
  items: CheckoutItem[];
  discountCents: number;
  /** Vazio: pedido sem entrega. */
  shipping: ShippingMethod[];
  ask: Ask;
  buyer: Buyer | null;
  returnUrl: string | null;
  postbackUrl: string | null;
  reference: string | null;
  metadata: Record<string, string>;
  /** Loja conectada que enviou o pedido. */
  storeId?: string | null;
  /** Pedido de exemplo do painel: mostra o checkout, mas não cobra. */
  sample?: boolean;
};

export const CHECKOUT_LIMITS = { items: 50, quantity: 999, metadata: 20 } as const;
/** Chaves que a Athenys preenche nas cobranças: a loja não pode trocar. */
const RESERVED = new Set(['checkout_id', 'external_reference', 'subtotal_cents', 'shipping_cents', 'shipping_method', 'discount_cents', 'phone', 'company', 'product_id', 'product_kind', 'order_bump', 'coupon', 'quantity', 'variant', 'gift', 'pix_discount_cents']);

const bad = (message: string) => new AppError(message, 400, 'invalid_checkout');
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max: number) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim().slice(0, max) : '');

export function webUrl(raw: unknown, field: string): string | null {
  const v = typeof raw === 'string' ? raw.trim() : '';
  if (!v) return null;
  try {
    const url = new URL(v);
    if (v.length <= 1000 && (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password) return url.toString();
  } catch {
    /* cai no erro abaixo */
  }
  throw bad(`"${field}" precisa ser um endereço completo, começando com https://.`);
}

function cents(raw: unknown, field: string, min: number): number {
  if (!Number.isInteger(raw) || (raw as number) < min || (raw as number) > 100_000_000) throw bad(`"${field}" deve ser um inteiro em centavos (ex.: 1050 = R$ 10,50).`);
  return raw as number;
}

function readItems(raw: unknown): CheckoutItem[] {
  if (!Array.isArray(raw) || !raw.length) throw bad('Envie "items" com pelo menos um produto.');
  if (raw.length > CHECKOUT_LIMITS.items) throw bad(`Envie no máximo ${CHECKOUT_LIMITS.items} itens.`);
  return raw.map((r, i) => {
    const at = `items[${i}]`;
    if (!isObject(r)) throw bad(`"${at}" deve ser um objeto com name e amount.`);
    const name = text(r.name, 120);
    if (!name) throw bad(`Falta "${at}.name".`);
    const quantity = r.quantity ?? 1;
    if (!Number.isInteger(quantity) || (quantity as number) < 1 || (quantity as number) > CHECKOUT_LIMITS.quantity) throw bad(`"${at}.quantity" deve ser um inteiro de 1 a ${CHECKOUT_LIMITS.quantity}.`);
    return { name, details: text(r.details, 120) || null, image: webUrl(r.image_url, `${at}.image_url`), cents: cents(r.amount, `${at}.amount`, 0), quantity: quantity as number };
  });
}

function readShipping(raw: unknown): ShippingMethod[] {
  if (raw === undefined || raw === null) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  if (!list.length || list.length > 5) throw bad('"shipping" aceita de 1 a 5 opções de frete.');
  return list.map((r, i) => {
    const at = Array.isArray(raw) ? `shipping[${i}]` : 'shipping';
    if (!isObject(r)) throw bad(`"${at}" deve ser um objeto com name e amount.`);
    const name = text(r.name, 40);
    if (!name) throw bad(`Falta "${at}.name".`);
    const days = (key: 'min_days' | 'max_days') => {
      const v = r[key];
      if (v === undefined || v === null) return null;
      if (!Number.isInteger(v) || (v as number) < 1 || (v as number) > 120) throw bad(`"${at}.${key}" deve ser de 1 a 120 dias úteis.`);
      return v as number;
    };
    const [minDays, maxDays] = [days('min_days'), days('max_days')];
    if (minDays !== null && maxDays !== null && minDays > maxDays) throw bad(`"${at}": o prazo mínimo é maior que o máximo.`);
    return { id: `f${i + 1}`, name, cents: cents(r.amount, `${at}.amount`, 0), minDays, maxDays };
  });
}

function readAsk(raw: unknown, defaults: Ask): Ask {
  if (raw === undefined || raw === null) return defaults;
  if (!isObject(raw)) throw bad('"collect" deve ser um objeto com customer, document e address.');
  const ask = { ...defaults };
  for (const [k, v] of Object.entries(raw)) {
    if (!(k in ask)) throw bad(`"collect.${k}" não existe. Use customer, document ou address.`);
    if (typeof v !== 'boolean') throw bad(`"collect.${k}" deve ser true ou false.`);
    ask[k as AskGroup] = v;
  }
  return ask;
}

const ADDRESS_NAMES = { zip: 'zip (CEP)', street: 'street (rua)', number: 'number (número)', district: 'district (bairro)', city: 'city (cidade)', state: 'state (UF)' } as const;

/** Dado enviado e ilegível viraria uma pergunta a mais, ou um pedido errado: a loja fica sabendo na hora. */
function checkSent(raw: Record<string, unknown>, buyer: Buyer | null) {
  const sent = (names: string[]) => Object.entries(raw).some(([k, v]) => names.includes(k.toLowerCase()) && text(v, 200));
  if (sent(['document', 'documento', 'cpf', 'cnpj', 'cpf_cnpj']) && !buyer?.document) throw bad('"customer.document" precisa ter os 11 números do CPF ou os 14 do CNPJ.');
  if (buyer?.email && !isValidEmail(buyer.email)) throw bad('"customer.email" não é um e-mail válido.');
  if (sent(['phone', 'telefone', 'celular', 'whatsapp']) && (buyer?.phone.length ?? 0) < 10) throw bad('"customer.phone" precisa ter DDD e número.');
}

export function readCheckout(body: Record<string, unknown>, defaults: { ask: Ask; returnUrl: string | null }): CheckoutOrder {
  const items = readItems(body.items);
  const shipping = readShipping(body.shipping);
  const ask = readAsk(body.collect, defaults.ask);
  if (!shipping.length && isObject(body.collect) && body.collect.address === true) throw bad('Para pedir o endereço, envie também "shipping". Use amount 0 se o frete for grátis.');
  if (!shipping.length) ask.address = false;

  for (const k of ['customer', 'address'] as const) if (body[k] !== undefined && body[k] !== null && !isObject(body[k])) throw bad(`"${k}" deve ser um objeto.`);
  const raw = { ...(body.customer as object | undefined), ...(shipping.length ? (body.address as object | undefined) : null) } as Record<string, unknown>;
  const buyer = readBuyer(Object.entries(raw));
  checkSent(raw, buyer);
  if (!ask.customer && (buyer?.name.length ?? 0) < 3) throw new AppError('A loja já pede os dados do comprador, então envie "customer.name".', 400, 'missing_customer');
  if (!ask.address && shipping.length) {
    const missing = (Object.keys(ADDRESS_NAMES) as (keyof typeof ADDRESS_NAMES)[]).filter((k) => (k === 'zip' ? buyer?.zip.length !== 8 : !buyer?.[k]));
    if (missing.length) throw new AppError(`A loja já pede o endereço, então envie em "address": ${missing.map((k) => ADDRESS_NAMES[k]).join(', ')}.`, 400, 'missing_address');
  }

  const discountCents = body.discount === undefined || body.discount === null ? 0 : cents(body.discount, 'discount', 0);
  const metadata: Record<string, string> = {};
  if (body.metadata !== undefined && body.metadata !== null) {
    if (!isObject(body.metadata)) throw bad('"metadata" deve ser um objeto.');
    const entries = Object.entries(body.metadata);
    if (entries.length > CHECKOUT_LIMITS.metadata) throw bad(`"metadata" aceita até ${CHECKOUT_LIMITS.metadata} campos.`);
    for (const [k, v] of entries) {
      if (RESERVED.has(k)) throw bad(`"metadata.${k}" é reservado. Use outro nome.`);
      metadata[k.slice(0, 40)] = text(v, 500);
    }
  }
  const order: CheckoutOrder = {
    items,
    discountCents,
    shipping,
    ask,
    buyer,
    returnUrl: webUrl(body.return_url, 'return_url') ?? defaults.returnUrl,
    postbackUrl: typeof body.postback_url === 'string' && body.postback_url.trim() ? body.postback_url.trim() : null,
    reference: text(body.external_reference, 120) || null,
    metadata,
  };
  const products = itemsCents(order);
  if (discountCents >= products) throw bad('"discount" precisa ser menor que a soma dos produtos.');
  for (const m of shipping.length ? shipping : [null]) assertAmountCents(products - discountCents + (m?.cents ?? 0));
  return order;
}

export const itemsCents = (order: Pick<CheckoutOrder, 'items'>) => order.items.reduce((s, i) => s + i.cents * i.quantity, 0);
export const orderTitle = (items: CheckoutItem[]) => (items.length === 1 ? items[0].name : `${items.reduce((s, i) => s + i.quantity, 0)} produtos`);
export const orderDescription = (items: CheckoutItem[]) => items.map((i) => `${i.quantity > 1 ? `${i.quantity}x ` : ''}${i.name}${i.details ? ` (${i.details})` : ''}`).join(' + ').slice(0, 300);
export const methodLabel = (m: ShippingMethod) => [m.name, deadlineLabel(m)].filter(Boolean).join(', ');

/** Grupo que a loja já pediu vale o que ela enviou, mesmo que o formulário traga outra coisa. */
export function finalBuyer(order: Pick<CheckoutOrder, 'ask' | 'buyer'>, form: Buyer | null): Buyer {
  const empty: Buyer = { name: '', company: '', email: '', phone: '', document: '', zip: '', street: '', number: '', complement: '', district: '', city: '', state: '' };
  const pick = (ours: boolean) => ({ ...empty, ...(ours ? form : order.buyer) });
  const [who, doc, where] = [pick(order.ask.customer), pick(order.ask.document), pick(order.ask.address)];
  return {
    name: who.name, email: who.email, phone: who.phone,
    document: doc.document, company: doc.document.length === 14 ? pick(order.ask.customer && order.ask.document).company : '',
    zip: where.zip, street: where.street, number: where.number, complement: where.complement, district: where.district, city: where.city, state: where.state,
  };
}
