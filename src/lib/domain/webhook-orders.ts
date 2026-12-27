import { db } from '../db';
import { appUrl } from '../util';
import type { PaymentRow } from '../types';

/**
 * Webhooks no formato da Cakto: corpo { secret, event, data } e "data" na forma de pedido.
 * Assim, ferramentas que já recebem webhooks da Cakto conseguem receber da Athenys com pouca ou nenhuma mudança.
 */

export type OrderEvent = 'purchase_approved' | 'pix_gerado' | 'pix_expirado' | 'refund';

export const ORDER_EVENTS: { id: OrderEvent; label: string; legacy: string }[] = [
  { id: 'pix_gerado', label: 'Pix gerado', legacy: 'payment.created' },
  { id: 'purchase_approved', label: 'Compra aprovada', legacy: 'payment.paid' },
  { id: 'pix_expirado', label: 'Pix expirado', legacy: 'payment.expired' },
  { id: 'refund', label: 'Reembolso', legacy: 'payment.refunded' },
];

/** Todos os eventos da Cakto, na mesma ordem da tela de webhooks dela. `ready` = a Athenys já gera. */
export const CAKTO_EVENTS: { id: string; label: string; ready: boolean }[] = [
  { id: 'boleto_gerado', label: 'Boleto gerado', ready: false },
  { id: 'pix_gerado', label: 'Pix gerado', ready: true },
  { id: 'purchase_approved', label: 'Compra aprovada', ready: true },
  { id: 'purchase_refused', label: 'Compra recusada', ready: false },
  { id: 'refund', label: 'Reembolso', ready: true },
  { id: 'chargeback', label: 'Chargeback', ready: false },
  { id: 'subscription_canceled', label: 'Assinatura cancelada', ready: false },
  { id: 'subscription_renewed', label: 'Assinatura renovada', ready: false },
  { id: 'checkout_abandonment', label: 'Abandono de Checkout', ready: false },
  { id: 'picpay_gerado', label: 'PicPay gerado', ready: false },
  { id: 'nubank_gerado', label: 'Nubank gerado', ready: false },
  { id: 'subscription_created', label: 'Assinatura criada', ready: false },
  { id: 'subscription_renewal_refused', label: 'Renovação de assinatura recusada', ready: false },
  { id: 'subscription_paused', label: 'Assinatura pausada', ready: false },
  { id: 'subscription_reactivated', label: 'Assinatura reativada', ready: false },
  { id: 'subscription_overdue', label: 'Assinatura atrasada', ready: false },
  { id: 'subscription_recovered', label: 'Assinatura recuperada', ready: false },
  { id: 'refund_requested', label: 'Reembolso solicitado', ready: false },
  { id: 'chargeback_defense_available', label: 'Defesa de chargeback ou MED disponível', ready: false },
  { id: 'purchase_email_not_delivered', label: 'E-mail de compra não entregue', ready: false },
  { id: 'oxxo_gerado', label: 'OXXO gerado', ready: false },
  { id: 'spei_gerado', label: 'SPEI gerado', ready: false },
  { id: 'pse_gerado', label: 'PSE gerado', ready: false },
  { id: 'nequi_gerado', label: 'Nequi gerado', ready: false },
  { id: 'pix_expirado', label: 'Pix expirado', ready: true },
  { id: 'installment_paid', label: 'Parcela paga — Parcelamento Inteligente', ready: false },
  { id: 'installment_refused', label: 'Parcela recusada — Parcelamento Inteligente', ready: false },
  { id: 'installments_overdue', label: 'Parcelamento em atraso', ready: false },
  { id: 'installments_regularized', label: 'Parcelamento regularizado', ready: false },
  { id: 'installments_completed', label: 'Parcelamento concluído', ready: false },
  { id: 'installments_canceled', label: 'Parcelamento cancelado', ready: false },
  { id: 'renewal_pending', label: 'Renovação pendente', ready: false },
];

/** Eventos que a Cakto tem e a Athenys ainda não gera (mostrados como "Em breve"). */
export const SOON_EVENTS = CAKTO_EVENTS.filter((e) => !e.ready).map((e) => e.label);

export function orderEventFromLegacy(type: string): OrderEvent | null {
  return ORDER_EVENTS.find((e) => e.legacy === type)?.id ?? null;
}

const reais = (cents: number) => Math.round(cents) / 100;
const STATUS: Record<string, string> = { pending: 'waiting_payment', paid: 'paid', expired: 'canceled', refunded: 'refunded' };

type ItemInfo = {
  id: string;
  offerType: 'main' | 'orderbump';
  amountCents: number;
  offer: { id: string; name: string; price: number; image: string | null; currency: 'BRL' } | null;
  product: { id: string; short_id: string; name: string; type: 'unique'; supportEmail: string; invoiceDescription: string };
};

export type OrderContext = {
  payment: PaymentRow;
  productId: string | null;
  items: ItemInfo[];
  address: Record<string, string | null> | null;
  producerEmail: string;
};

function shortId(id: string): string {
  return id.replace(/^[a-z]+_/, '').slice(-7);
}

/** Lê tudo o que o webhook precisa sobre uma cobrança: produto, oferta, order bumps e endereço. */
export async function loadOrderContext(paymentId: string): Promise<OrderContext | null> {
  const payment = await db().first<PaymentRow>('SELECT * FROM payments WHERE id = ?', [paymentId]);
  if (!payment) return null;
  const meta = (payment.metadata ? JSON.parse(payment.metadata) : {}) as Record<string, string>;
  const link = payment.payment_link_id
    ? await db().first<{ id: string; name: string; description: string | null; amount_cents: number }>(
        'SELECT id, name, description, amount_cents FROM payment_links WHERE id = ?',
        [payment.payment_link_id],
      )
    : undefined;
  const product = link
    ? await db().first<{ id: string; name: string; image_url: string | null; link_id: string }>(
        `SELECT id, name, image_url, link_id FROM products WHERE link_id = ?
         UNION ALL
         SELECT p.id, p.name, p.image_url, p.link_id FROM product_offers o JOIN products p ON p.id = o.product_id WHERE o.link_id = ?
         LIMIT 1`,
        [link.id, link.id],
      )
    : undefined;
  const support = product
    ? await db().first<{ support_email: string | null }>('SELECT support_email FROM product_settings WHERE product_id = ?', [product.id])
    : undefined;
  const merchant = await db().first<{ email: string }>(
    'SELECT u.email FROM merchants m JOIN users u ON u.id = m.user_id WHERE m.id = ?',
    [payment.merchant_id],
  );

  const bumpIds = (meta.order_bump ?? '').split(',').filter(Boolean);
  const bumps = bumpIds.length
    ? await db().all<{ id: string; title: string; amount_cents: number }>(
        `SELECT id, title, amount_cents FROM order_bumps WHERE id IN (${bumpIds.map(() => '?').join(',')})`,
        bumpIds,
      )
    : [];

  const supportEmail = support?.support_email ?? '';
  const mainProduct = product
    ? { id: product.id, short_id: shortId(product.id), name: product.name, type: 'unique' as const, supportEmail, invoiceDescription: '' }
    : {
        id: link?.id ?? payment.id,
        short_id: shortId(link?.id ?? payment.id),
        name: link?.name ?? payment.description ?? 'Cobrança',
        type: 'unique' as const,
        supportEmail,
        invoiceDescription: '',
      };
  const offerName = link ? (product && link.id !== product.link_id ? link.description || link.name : link.name) : null;
  const bumpTotal = bumps.reduce((s, b) => s + b.amount_cents, 0);
  const items: ItemInfo[] = [
    {
      id: payment.id,
      offerType: 'main',
      amountCents: Math.max(payment.amount_cents - bumpTotal, 0),
      offer: link ? { id: link.id, name: offerName ?? link.name, price: reais(link.amount_cents), image: product?.image_url ?? null, currency: 'BRL' } : null,
      product: mainProduct,
    },
    ...bumps.map((b) => ({
      id: `${payment.id}_${b.id}`,
      offerType: 'orderbump' as const,
      amountCents: b.amount_cents,
      offer: { id: b.id, name: b.title, price: reais(b.amount_cents), image: null, currency: 'BRL' as const },
      product: { id: b.id, short_id: shortId(b.id), name: b.title, type: 'unique' as const, supportEmail, invoiceDescription: '' },
    })),
  ];

  const ship = await db().first<Record<string, string | null>>('SELECT * FROM order_shipping WHERE payment_id = ?', [payment.id]);
  const address = ship
    ? { country: 'BR', state: ship.state, city: ship.city, zipcode: ship.zip, street: ship.street, neighborhood: ship.district, complement: ship.complement, number: ship.number }
    : null;

  return { payment, productId: product?.id ?? null, items, address, producerEmail: merchant?.email ?? '' };
}

/** Monta o "data" de um item do pedido, com os mesmos nomes de campo da Cakto. */
export function orderData(ctx: OrderContext, item: ItemInfo): Record<string, unknown> {
  const p = ctx.payment;
  const meta = (p.metadata ? JSON.parse(p.metadata) : {}) as Record<string, string>;
  const main = item.offerType === 'main';
  const share = p.amount_cents > 0 ? item.amountCents / p.amount_cents : 0;
  const subtotal = Number(meta.subtotal_cents) || p.amount_cents;
  const discountCents = main ? Math.max(subtotal + (Number(meta.shipping_cents) || 0) - p.amount_cents, 0) : 0;
  const feeCents = Math.round(p.fee_cents * share);
  const doc = (p.customer_document ?? '').replace(/\D/g, '');
  const phone = (meta.phone ?? '').replace(/\D/g, '');
  const refId = shortId(p.id).toUpperCase();
  return {
    id: item.id,
    refId: main ? refId : shortId(item.id).toUpperCase(),
    customer: {
      id: null,
      name: p.customer_name,
      email: p.customer_email,
      phone: phone ? (phone.startsWith('55') ? phone : `55${phone}`) : null,
      phoneCountry: phone ? 'BR' : null,
      birthDate: null,
      docType: doc.length === 14 ? 'cnpj' : doc ? 'cpf' : null,
      docNumber: doc || null,
    },
    address: ctx.address,
    // Só em produto físico: o que separar e enviar.
    ...(main && meta.quantity ? { quantity: Number(meta.quantity), variant: meta.variant ?? null, shipping_method: meta.shipping_method ?? null } : {}),
    shipping: ctx.address && main ? { amount: reais(Number(meta.shipping_cents) || 0) } : null,
    affiliate: '',
    offer: item.offer,
    offer_type: item.offerType,
    product: item.product,
    checkout: null,
    subscription: null,
    subscription_period: null,
    parent_order: main ? '' : refId,
    checkoutUrl: p.payment_link_id ? `${appUrl()}/l/${p.payment_link_id}` : null,
    status: STATUS[p.status] ?? p.status,
    baseAmount: reais(item.amountCents + discountCents),
    discount: (discountCents / 100).toFixed(2),
    amount: reais(item.amountCents),
    currency: 'BRL',
    countryCode: 'BR',
    commissions: [{ user: ctx.producerEmail, type: 'producer', percentage: 100, totalAmount: reais(item.amountCents - feeCents) }],
    fees: reais(feeCents),
    charged_fees: null,
    interest: null,
    additionalInstallmentInterest: null,
    couponCode: main ? (meta.coupon ?? null) : null,
    reason: null,
    refusal_category: null,
    refund_reason: null,
    smart_installment: null,
    installments: 1,
    paymentMethod: 'pix',
    paymentMethodName: 'Pix',
    paidAt: p.paid_at,
    createdAt: p.created_at,
    due_date: p.expires_at,
    refundedAt: p.refunded_at,
    chargedbackAt: null,
    canceledAt: p.status === 'expired' ? p.expires_at : null,
    utm_source: meta.utm_source ?? null,
    utm_medium: meta.utm_medium ?? null,
    utm_campaign: meta.utm_campaign ?? null,
    utm_term: meta.utm_term ?? null,
    utm_content: meta.utm_content ?? null,
    sck: meta.sck ?? null,
    src: meta.src ?? null,
    callback: null,
    fbc: null,
    fbp: null,
    pix: { qrCode: p.pix_code, expirationDate: p.expires_at },
  };
}

/** Corpos a enviar: um por item (individual) ou um só com a lista de itens (agrupado). */
export function orderBodies(ctx: OrderContext, event: OrderEvent, secret: string, mode: 'individual' | 'grouped'): string[] {
  if (mode === 'grouped') {
    return [JSON.stringify({ secret, event, data: ctx.items.map((i) => orderData(ctx, i)) })];
  }
  return ctx.items.map((i) => JSON.stringify({ secret, event, data: orderData(ctx, i) }));
}

/** Exemplo fixo para o "Modelo" e para o botão de teste (não é uma venda real). */
export function sampleBody(event: OrderEvent, secret: string, mode: 'individual' | 'grouped'): string {
  const now = new Date().toISOString();
  const data = {
    id: 'pay_exemplo0000000000',
    refId: 'EXEMPLO',
    customer: { id: null, name: 'Maria Silva', email: 'maria@exemplo.com', phone: '5511999999999', phoneCountry: 'BR', birthDate: null, docType: 'cpf', docNumber: '12345678909' },
    address: null,
    shipping: null,
    affiliate: '',
    offer: { id: 'lnk_exemplo', name: 'Oferta principal', price: 97, image: null, currency: 'BRL' },
    offer_type: 'main',
    product: { id: 'prd_exemplo', short_id: 'EXEMPLO', name: 'Produto de teste', type: 'unique', supportEmail: 'suporte@exemplo.com', invoiceDescription: '' },
    checkout: null,
    subscription: null,
    subscription_period: null,
    parent_order: '',
    checkoutUrl: `${appUrl()}/l/lnk_exemplo`,
    status: event === 'purchase_approved' ? 'paid' : event === 'pix_gerado' ? 'waiting_payment' : event === 'refund' ? 'refunded' : 'canceled',
    baseAmount: 97,
    discount: '0.00',
    amount: 97,
    currency: 'BRL',
    countryCode: 'BR',
    commissions: [{ user: 'produtor@exemplo.com', type: 'producer', percentage: 100, totalAmount: 93.6 }],
    fees: 3.4,
    charged_fees: null,
    interest: null,
    additionalInstallmentInterest: null,
    couponCode: null,
    reason: null,
    refusal_category: null,
    refund_reason: null,
    smart_installment: null,
    installments: 1,
    paymentMethod: 'pix',
    paymentMethodName: 'Pix',
    paidAt: event === 'purchase_approved' ? now : null,
    createdAt: now,
    due_date: now,
    refundedAt: event === 'refund' ? now : null,
    chargedbackAt: null,
    canceledAt: event === 'pix_expirado' ? now : null,
    utm_source: null,
    utm_medium: null,
    utm_campaign: null,
    utm_term: null,
    utm_content: null,
    sck: null,
    src: null,
    callback: null,
    fbc: null,
    fbp: null,
    pix: { qrCode: '00020126...exemplo', expirationDate: now },
  };
  return JSON.stringify({ secret, event, data: mode === 'grouped' ? [data] : data }, null, 2);
}
