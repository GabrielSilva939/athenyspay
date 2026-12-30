'use server';

import { redirect } from 'next/navigation';
import QRCode from 'qrcode';
import { headers } from 'next/headers';
import { savePaymentTracking, trackingFromForm } from '@/lib/domain/tracking';
import { db } from '@/lib/db';
import { pixNeeds } from '@/lib/domain/pix-route';
import { getActivePaymentLink } from '@/lib/domain/links';
import { createPayment, getPaymentChecked } from '@/lib/domain/payments';
import { consumeCoupon, getOrderBump, previewCoupon, type OrderBumpRow } from '@/lib/domain/growth';
import { getCheckoutExtras } from '@/lib/domain/checkout';
import { cleanShippingInput, getProductByLink, isSoldOut, saveShipping } from '@/lib/domain/products';
import { getPerks } from '@/lib/domain/perks';
import { chooseItem, getOrderRoute, loadPhysicalOffer, saveOrderItem } from '@/lib/domain/physical';
import { getMerchantById } from '@/lib/domain/users';
import { getProductSettings } from '@/lib/domain/product-shell';
import { AppError, errorMessage, formatBRL } from '@/lib/util';
import { NO_PERKS, PHYSICAL_LIMITS, deadlineLabel, pixDiscount, type PixOrder } from '@/lib/physical';
import type { MerchantRow, PaymentRow } from '@/lib/types';

const str = (fd: FormData, key: string) => String(fd.get(key) ?? '').trim();

async function loadBumps(linkId: string, ids: string[]): Promise<OrderBumpRow[]> {
  const unique = [...new Set(ids.filter(Boolean))].slice(0, 5);
  const found = await Promise.all(unique.map((id) => getOrderBump(linkId, id)));
  return found.filter((b): b is OrderBumpRow => !!b);
}

/** Prévia do cupom no checkout, antes de gerar o Pix. Não consome o uso. */
export async function previewCouponAction(
  linkId: string,
  code: string,
  bumpIds: string[],
  quantity = 1,
): Promise<{ ok: true; code: string; discountCents: number; label: string } | { ok: false; error: string }> {
  try {
    const link = await getActivePaymentLink(linkId);
    if (!link) throw new AppError('Este checkout não está disponível.');
    const bumps = await loadBumps(link.id, bumpIds);
    const units = Number.isInteger(quantity) && quantity >= 1 && quantity <= PHYSICAL_LIMITS.quantity ? quantity : 1;
    const subtotal = link.amount_cents * units + bumps.reduce((s, b) => s + b.amount_cents, 0);
    const c = await previewCoupon(link.merchant_id, code, subtotal);
    if (!c.id) throw new AppError('Digite o código do cupom.');
    return { ok: true, code: c.code, discountCents: c.discountCents, label: `-${formatBRL(c.discountCents)}` };
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}

/**
 * Checkout público de um link (ou produto): calcula o total no servidor
 * (produto × quantidade + order bumps - cupom + frete) e cria a cobrança.
 */
async function createOrder(linkId: string, formData: FormData): Promise<PaymentRow> {
  let couponId: string | null = null;
  const link = await getActivePaymentLink(linkId);
  if (!link) throw new AppError('Este link de pagamento não está disponível.');
  const [merchant, product, extras, bumps, needs] = await Promise.all([
    getMerchantById(link.merchant_id),
    getProductByLink(link.id),
    getCheckoutExtras(link.id),
    loadBumps(link.id, formData.getAll('bump').map(String)),
    pixNeeds(link.merchant_id),
  ]);
  if (!merchant) throw new AppError('Loja não encontrada.');
  if (product && !product.active) throw new AppError('Este produto não está à venda no momento.');
  if (product && isSoldOut(product)) throw new AppError('Produto esgotado.');
  const ps = product ? await getProductSettings(product.id, product.kind) : null;
  const needsAddress = product?.kind === 'physical' || !!ps?.request_address;
  if (ps?.confirm_email && str(formData, 'email').toLowerCase() !== str(formData, 'emailConfirm').toLowerCase()) {
    throw new AppError('Os e-mails informados não são iguais.');
  }
  if (ps && !ps.coupon_field) formData.set('coupon', '');

  const phone = str(formData, 'phone').replace(/\D/g, '');
  const document = str(formData, 'document').replace(/\D/g, '');
  if ((extras.require_phone || needs.phone || needsAddress) && phone.length < 10) throw new AppError('Informe um celular com DDD.');
  const company = str(formData, 'company').slice(0, 120);
  if (company && document.length !== 14) throw new AppError('Informe o CNPJ da empresa.');
  if ((extras.require_document || needs.payer) && document.length !== 11 && document.length !== 14) throw new AppError('Informe um CPF ou CNPJ válido.');

  const shipping =
    needsAddress
      ? cleanShippingInput({
          phone,
          zip: str(formData, 'zip'),
          street: str(formData, 'street'),
          number: str(formData, 'number'),
          complement: str(formData, 'complement'),
          district: str(formData, 'district'),
          city: str(formData, 'city'),
          state: str(formData, 'state'),
        })
      : null;
  const bumpTotal = bumps.reduce((s, b) => s + b.amount_cents, 0);
  const [offer, perks] = product?.kind === 'physical' ? await Promise.all([loadPhysicalOffer(product), getPerks(link.id)]) : [null, NO_PERKS];
  const item =
    offer
      ? chooseItem(
          offer,
          { quantity: str(formData, 'quantity'), values: formData.getAll('option').map(String), method: str(formData, 'shippingMethod') },
          (quantity) => link.amount_cents * quantity + bumpTotal,
        )
      : null;
  const shippingCents = item?.method.cents ?? 0;
  const subtotal = link.amount_cents * (item?.quantity ?? 1) + bumpTotal;

  const coupon = await previewCoupon(link.merchant_id, str(formData, 'coupon'), subtotal);
  if (coupon.id) {
    const ok = await consumeCoupon(coupon.id);
    if (!ok) throw new AppError('Este cupom atingiu o limite de usos.');
    couponId = coupon.id;
  }

  const products = subtotal - coupon.discountCents;
  const pixOff = pixDiscount(perks.pixPercent, products);
  const gift = perks.gift && subtotal >= perks.gift.fromCents ? perks.gift : null;

  const main = item ? `${item.quantity > 1 ? `${item.quantity}x ` : ''}${link.name}${item.variant ? ` (${item.variant})` : ''}` : link.name;
  const description = [main, ...bumps.map((b) => b.title), ...(gift ? [`Brinde: ${gift.title}`] : [])].join(' + ');
  const metadata: Record<string, string> = { subtotal_cents: String(subtotal) };
  if (coupon.id) metadata.coupon = coupon.code;
  if (bumps.length) metadata.order_bump = bumps.map((b) => b.id).join(',');
  if (product) {
    metadata.product_id = product.id;
    metadata.product_kind = product.kind;
  }
  if (shippingCents) metadata.shipping_cents = String(shippingCents);
  if (item) {
    metadata.quantity = String(item.quantity);
    if (item.variant) metadata.variant = item.variant;
    metadata.shipping_method = [item.method.name, deadlineLabel(item.method)].filter(Boolean).join(', ');
  }
  if (pixOff) metadata.pix_discount_cents = String(pixOff);
  if (gift) metadata.gift = gift.title;
  if (company) metadata.company = company;
  if (phone) metadata.phone = phone;
  const tracking = trackingFromForm(formData);
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'src', 'sck'] as const) {
    const v = tracking[k];
    if (v) metadata[k] = v;
  }
  const h = await headers();
  tracking.clientIp = (h.get('x-forwarded-for') ?? h.get('x-real-ip') ?? '').split(',')[0].trim() || null;
  tracking.userAgent = h.get('user-agent');

  try {
    const { payment } = await createPayment(merchant as MerchantRow, {
      amountCents: products - pixOff + shippingCents,
      description,
      customerName: str(formData, 'name'),
      customerEmail: str(formData, 'email') || null,
      customerDocument: document || null,
      metadata,
      paymentLinkId: link.id,
      actor: { type: 'public' },
    });
    await Promise.all([
      shipping && product ? saveShipping(payment.id, product, shipping) : null,
      item && product ? saveOrderItem(payment.id, product.id, link.amount_cents, item) : null,
      savePaymentTracking(payment.id, link.merchant_id, tracking),
    ]);
    return payment;
  } catch (err) {
    if (couponId) await db().run('UPDATE coupons SET uses = uses - 1 WHERE id = ? AND uses > 0', [couponId]);
    throw err;
  }
}

/** Cria a cobrança e vai para a página do Pix. O erro volta para o formulário, que mantém o que o comprador já digitou. */
export async function payLinkAction(linkId: string, formData: FormData): Promise<{ error: string }> {
  let paymentId: string;
  try {
    paymentId = (await createOrder(linkId, formData)).id;
  } catch (err) {
    return { error: errorMessage(err) };
  }
  redirect(`/pay/${paymentId}`);
}

async function pixOrder(p: PaymentRow): Promise<PixOrder> {
  const [qr, route] = await Promise.all([QRCode.toString(p.pix_code, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }), getOrderRoute(p.id)]);
  return { id: p.id, code: p.pix_code, qr, expiresAt: p.expires_at, amountCents: p.amount_cents, route };
}

/** Produto físico: cria a cobrança e devolve o Pix, para o comprador pagar sem sair do checkout. */
export async function payTransparentAction(linkId: string, formData: FormData): Promise<{ pix: PixOrder } | { error: string }> {
  try {
    return { pix: await pixOrder(await createOrder(linkId, formData)) };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

/** Traz de volta o Pix de quem recarregou o checkout, enquanto ele ainda pode ser pago. */
export async function resumePixAction(linkId: string, paymentId: string): Promise<{ pix: PixOrder | null; paid: boolean }> {
  if (!/^pay_[a-f0-9]{8,40}$/.test(paymentId)) return { pix: null, paid: false };
  const p = await getPaymentChecked(paymentId);
  if (!p || p.payment_link_id !== linkId) return { pix: null, paid: false };
  return { pix: p.status === 'pending' ? await pixOrder(p) : null, paid: p.status === 'paid' };
}
