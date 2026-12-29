'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import QRCode from 'qrcode';
import { checkoutRoute, getCheckout, getCheckoutPurchase, payCheckout } from '@/lib/domain/checkout-api';
import { getPaymentChecked } from '@/lib/domain/payments';
import { trackingFromForm } from '@/lib/domain/tracking';
import type { PixOrder } from '@/lib/physical';
import type { PaymentRow } from '@/lib/types';
import { errorMessage } from '@/lib/util';

async function charge(checkoutId: string, formData: FormData): Promise<PaymentRow> {
  const tracking = trackingFromForm(formData);
  const h = await headers();
  tracking.clientIp = (h.get('x-forwarded-for') ?? h.get('x-real-ip') ?? '').split(',')[0].trim() || null;
  tracking.userAgent = h.get('user-agent');
  return payCheckout(checkoutId, formData, tracking);
}

async function pixOrder(p: PaymentRow): Promise<PixOrder> {
  const [qr, route] = await Promise.all([
    QRCode.toString(p.pix_code, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }),
    getCheckoutPurchase(p.id).then((c) => checkoutRoute(p.merchant_id, c)),
  ]);
  return { id: p.id, code: p.pix_code, qr, expiresAt: p.expires_at, amountCents: p.amount_cents, route };
}

/** Pedido com entrega: o Pix aparece no próprio checkout. */
export async function payCheckoutAction(checkoutId: string, formData: FormData): Promise<{ pix: PixOrder } | { error: string }> {
  try {
    return { pix: await pixOrder(await charge(checkoutId, formData)) };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

/** Pedido sem entrega: vai para a página do Pix. */
export async function goPayCheckoutAction(checkoutId: string, formData: FormData): Promise<{ error: string }> {
  let id: string;
  try {
    id = (await charge(checkoutId, formData)).id;
  } catch (err) {
    return { error: errorMessage(err) };
  }
  redirect(`/pay/${id}`);
}

/** Traz de volta o Pix de quem recarregou o checkout. */
export async function resumeCheckoutAction(checkoutId: string, paymentId: string): Promise<{ pix: PixOrder | null; paid: boolean }> {
  const s = await getCheckout(checkoutId);
  const p = s?.payment?.id === paymentId ? await getPaymentChecked(paymentId) : null;
  return { pix: p?.status === 'pending' ? await pixOrder(p) : null, paid: p?.status === 'paid' };
}
