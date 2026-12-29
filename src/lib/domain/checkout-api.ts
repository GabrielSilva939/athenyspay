import { db } from '../db';
import { finalBuyer, itemsCents, methodLabel, orderDescription, readCheckout, webUrl, type CheckoutOrder } from '../checkout-api';
import { ASK_ALL, readBuyer, type Ask, type Buyer } from '../handoff';
import type { OrderRoute, ShippingMethod } from '../physical';
import type { MerchantRow, PaymentRow } from '../types';
import { AppError, addMinutes, appUrl, newId, nowIso, sha256 } from '../util';
import { audit } from './audit';
import { findCity } from './cities';
import { createPayment, getPaymentChecked } from './payments';
import { cleanShippingInput } from './products';
import { savePaymentTracking, type SaleTracking } from './tracking';
import { assertApproved } from './users';
import { assertSafeWebhookUrl } from './webhooks';

/** Checkout criado pela API: a loja de código próprio envia o pedido e manda o comprador para o endereço devolvido. */

const OPEN_MINUTES = 24 * 60;
/** Pedido que ninguém pagou é apagado depois deste prazo, com os dados do comprador. */
const KEEP_DAYS = 7;

export type CheckoutApiSettings = { ask: Ask; returnUrl: string | null };

export async function getCheckoutApiSettings(merchantId: string): Promise<CheckoutApiSettings> {
  const r = await db().first<{ ask_customer: number; ask_document: number; ask_address: number; return_url: string | null }>(
    'SELECT ask_customer, ask_document, ask_address, return_url FROM checkout_api_settings WHERE merchant_id = ?',
    [merchantId],
  );
  return r ? { ask: { customer: !!r.ask_customer, document: !!r.ask_document, address: !!r.ask_address }, returnUrl: r.return_url } : { ask: ASK_ALL, returnUrl: null };
}

export async function saveCheckoutApiSettings(merchantId: string, input: { ask: Ask; returnUrl: string }, actorId: string): Promise<void> {
  const url = webUrl(input.returnUrl, 'Endereço da loja');
  await db().run(
    `INSERT INTO checkout_api_settings (merchant_id, ask_customer, ask_document, ask_address, return_url, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(merchant_id) DO UPDATE SET ask_customer = excluded.ask_customer, ask_document = excluded.ask_document,
       ask_address = excluded.ask_address, return_url = excluded.return_url, updated_at = excluded.updated_at`,
    [merchantId, Number(input.ask.customer), Number(input.ask.document), Number(input.ask.address), url, nowIso()],
  );
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'checkout_api.updated', target: merchantId, details: { ...input.ask } });
}

type SessionRow = { id: string; merchant_id: string; data: string; expires_at: string; created_at: string };
type PaidRow = PaymentRow & { buyer: string; shipping: string | null };
export type CheckoutSession = {
  id: string;
  merchantId: string;
  order: CheckoutOrder;
  expiresAt: string;
  createdAt: string;
  /** A cobrança paga ou, sem ela, a última criada. */
  payment: PaidRow | null;
  /** Cobranças que já venceram: cada uma libera um Pix novo. */
  closed: number;
};

const isPaid = (p: PaymentRow | null) => p?.status === 'paid' || p?.status === 'refunded';

function readSession(row: SessionRow, payments: PaidRow[]): CheckoutSession {
  return {
    id: row.id,
    merchantId: row.merchant_id,
    order: JSON.parse(row.data) as CheckoutOrder,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    payment: payments.find(isPaid) ?? payments[0] ?? null,
    closed: payments.filter((p) => p.status !== 'pending').length,
  };
}

export async function getCheckout(id: string, merchantId?: string): Promise<CheckoutSession | null> {
  const [row, payments] = await Promise.all([
    db().first<SessionRow>('SELECT * FROM checkout_sessions WHERE id = ?', [id]),
    db().all<PaidRow>(
      'SELECT p.*, c.buyer, c.shipping FROM checkout_payments c JOIN payments p ON p.id = c.payment_id WHERE c.checkout_id = ? ORDER BY p.created_at DESC',
      [id],
    ),
  ]);
  return row && (!merchantId || row.merchant_id === merchantId) ? readSession(row, payments) : null;
}

export async function createCheckout(merchant: MerchantRow, body: Record<string, unknown>): Promise<CheckoutSession> {
  assertApproved(merchant);
  const order = readCheckout(body, await getCheckoutApiSettings(merchant.id));
  if (order.postbackUrl) order.postbackUrl = assertSafeWebhookUrl(order.postbackUrl);
  const row: SessionRow = { id: newId('chk'), merchant_id: merchant.id, data: JSON.stringify(order), expires_at: addMinutes(OPEN_MINUTES), created_at: nowIso() };
  await Promise.all([
    db().run('INSERT INTO checkout_sessions (id, merchant_id, data, expires_at, created_at) VALUES (?, ?, ?, ?, ?)', [row.id, row.merchant_id, row.data, row.expires_at, row.created_at]),
    db().run('DELETE FROM checkout_sessions WHERE merchant_id = ? AND expires_at < ? AND id NOT IN (SELECT checkout_id FROM checkout_payments)', [merchant.id, addMinutes(-KEEP_DAYS * 1440)]),
  ]);
  return readSession(row, []);
}

export function checkoutStatus(s: CheckoutSession): 'open' | 'paid' | 'expired' {
  if (isPaid(s.payment)) return 'paid';
  return s.payment?.status !== 'pending' && s.expiresAt < nowIso() ? 'expired' : 'open';
}

const buyerOut = (b: Buyer | null) => (b ? { name: b.name, email: b.email || null, phone: b.phone || null, document: b.document || null, company: b.company || null } : null);
const addressOut = (b: Buyer | null) =>
  b?.zip ? { zip: b.zip, street: b.street, number: b.number, complement: b.complement || null, district: b.district, city: b.city, state: b.state } : null;

export function serializeCheckout(s: CheckoutSession) {
  const o = s.order;
  const buyer = s.payment ? (JSON.parse(s.payment.buyer) as Buyer) : o.buyer;
  const chosen = s.payment?.shipping ? (JSON.parse(s.payment.shipping) as ShippingMethod) : null;
  const shippingOut = (m: ShippingMethod) => ({ name: m.name, amount: m.cents, min_days: m.minDays, max_days: m.maxDays });
  return {
    id: s.id,
    object: 'checkout',
    status: checkoutStatus(s),
    url: `${appUrl()}/c/${s.id}`,
    amount_cents: s.payment?.amount_cents ?? itemsCents(o) - o.discountCents + (o.shipping[0]?.cents ?? 0),
    collect: o.ask,
    items: o.items.map((i) => ({ name: i.name, details: i.details, image_url: i.image, amount: i.cents, quantity: i.quantity })),
    discount: o.discountCents,
    shipping: (chosen ? [chosen] : o.shipping).map(shippingOut),
    customer: buyerOut(buyer),
    address: o.shipping.length ? addressOut(buyer) : null,
    external_reference: o.reference,
    metadata: o.metadata,
    return_url: o.returnUrl,
    payment_id: s.payment?.id ?? null,
    created_at: s.createdAt,
    expires_at: s.expiresAt,
  };
}

/** O comprador confirmou: confere tudo de novo no servidor e cria a cobrança. Os mesmos dados devolvem o mesmo Pix. */
export async function payCheckout(id: string, form: FormData, tracking: SaleTracking): Promise<PaymentRow> {
  let s = await getCheckout(id);
  // Pix que venceu sem ninguém conferir: acerta a situação antes de decidir se é preciso outro.
  if (s?.payment?.status === 'pending' && s.payment.expires_at < nowIso()) {
    await getPaymentChecked(s.payment.id);
    s = await getCheckout(id);
  }
  if (!s) throw new AppError('Este checkout não existe mais. Volte à loja e finalize o pedido de novo.', 404, 'not_found');
  if (isPaid(s.payment)) throw new AppError('Este pedido já foi pago.', 400, 'already_paid');
  if (s.expiresAt < nowIso()) throw new AppError('Este checkout venceu. Volte à loja e finalize o pedido de novo.', 400, 'checkout_expired');
  const o = s.order;
  const buyer = finalBuyer(o, readBuyer(form.entries()));
  if (buyer.name.length < 3) throw new AppError('Informe o seu nome completo.', 400, 'invalid_customer');
  if (o.ask.customer && !buyer.email) throw new AppError('Informe o seu e-mail.', 400, 'invalid_customer');
  if (o.ask.customer && o.shipping.length && buyer.phone.length < 10) throw new AppError('Informe um celular com DDD.', 400, 'invalid_customer');
  if (o.ask.document && !buyer.document) throw new AppError('Informe um CPF ou CNPJ válido.', 400, 'invalid_customer');
  if (o.shipping.length) cleanShippingInput(buyer);
  const method = o.shipping.find((m) => m.id === form.get('shippingMethod')) ?? o.shipping[0] ?? null;

  const merchant = await db().first<MerchantRow>('SELECT * FROM merchants WHERE id = ?', [s.merchantId]);
  if (!merchant) throw new AppError('Loja não encontrada.', 404, 'not_found');
  const products = itemsCents(o);
  const metadata: Record<string, string> = { ...o.metadata, checkout_id: s.id, subtotal_cents: String(products) };
  if (o.reference) metadata.external_reference = o.reference;
  if (o.discountCents) metadata.discount_cents = String(o.discountCents);
  if (method) {
    metadata.shipping_cents = String(method.cents);
    metadata.shipping_method = methodLabel(method);
  }
  if (buyer.phone) metadata.phone = buyer.phone;
  if (buyer.company) metadata.company = buyer.company;
  const { payment } = await createPayment(merchant, {
    amountCents: products - o.discountCents + (method?.cents ?? 0),
    description: orderDescription(o.items),
    customerName: buyer.name,
    customerEmail: buyer.email || null,
    customerDocument: buyer.document || null,
    metadata,
    postbackUrl: o.postbackUrl,
    idempotencyKey: `checkout:${s.id}:${s.closed}:${sha256(JSON.stringify([buyer, method?.id])).slice(0, 24)}`,
    actor: { type: 'public' },
  });
  await Promise.all([
    db().run('INSERT INTO checkout_payments (payment_id, checkout_id, buyer, shipping, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(payment_id) DO NOTHING', [
      payment.id, s.id, JSON.stringify(buyer), method ? JSON.stringify(method) : null, nowIso(),
    ]),
    savePaymentTracking(payment.id, s.merchantId, tracking),
  ]);
  return payment;
}

export type CheckoutPurchase = { checkoutId: string; order: CheckoutOrder; buyer: Buyer; method: ShippingMethod | null };

/** O pedido da loja por trás de uma cobrança, para a página do Pix e o painel. */
export async function getCheckoutPurchase(paymentId: string): Promise<CheckoutPurchase | null> {
  const r = await db().first<{ checkout_id: string; buyer: string; shipping: string | null; data: string }>(
    'SELECT c.checkout_id, c.buyer, c.shipping, s.data FROM checkout_payments c JOIN checkout_sessions s ON s.id = c.checkout_id WHERE c.payment_id = ?',
    [paymentId],
  );
  return r ? { checkoutId: r.checkout_id, order: JSON.parse(r.data), buyer: JSON.parse(r.buyer), method: r.shipping ? JSON.parse(r.shipping) : null } : null;
}

/** Rota no mapa: da cidade do cadastro da loja até a do comprador. */
export async function checkoutRoute(merchantId: string, p: CheckoutPurchase | null): Promise<OrderRoute> {
  if (!p?.method) return { from: null, to: null, delivery: null };
  const store = await db().first<{ city: string | null; state: string | null }>('SELECT city, state FROM merchant_profiles WHERE merchant_id = ?', [merchantId]);
  return { from: findCity(store?.city ?? null, store?.state ?? null), to: findCity(p.buyer.city, p.buyer.state), delivery: methodLabel(p.method) };
}
