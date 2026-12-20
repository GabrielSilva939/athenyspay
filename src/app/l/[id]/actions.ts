'use server';

import { redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { getActivePaymentLink } from '@/lib/domain/links';
import { createPayment } from '@/lib/domain/payments';
import { consumeCoupon, getOrderBump, previewCoupon } from '@/lib/domain/growth';
import { getMerchantById } from '@/lib/domain/users';
import { errorMessage } from '@/lib/util';
import type { MerchantRow } from '@/lib/types';

/**
 * Checkout público de um link: calcula o total no servidor (produto + order bump - cupom),
 * cria a cobrança e redireciona para a página de pagamento.
 */
export async function payLinkAction(linkId: string, formData: FormData) {
  let paymentId: string;
  let couponId: string | null = null;
  try {
    const link = await getActivePaymentLink(linkId);
    if (!link) throw new Error('Este link de pagamento não está disponível.');
    const merchant = await getMerchantById(link.merchant_id);
    if (!merchant) throw new Error('Loja não encontrada.');

    const bumpId = String(formData.get('bump') ?? '');
    const bump = bumpId ? await getOrderBump(link.id, bumpId) : undefined;
    const subtotal = link.amount_cents + (bump?.amount_cents ?? 0);

    const coupon = await previewCoupon(link.merchant_id, String(formData.get('coupon') ?? ''), subtotal);
    if (coupon.id) {
      const ok = await consumeCoupon(coupon.id);
      if (!ok) throw new Error('Este cupom atingiu o limite de usos.');
      couponId = coupon.id;
    }

    const description = bump ? `${link.name} + ${bump.title}` : link.name;
    const metadata: Record<string, string> = { subtotal_cents: String(subtotal) };
    if (coupon.id) metadata.coupon = coupon.code;
    if (bump) metadata.order_bump = bump.id;

    try {
      const { payment } = await createPayment(merchant as MerchantRow, {
        amountCents: subtotal - coupon.discountCents,
        description,
        customerName: String(formData.get('name') ?? ''),
        customerEmail: String(formData.get('email') ?? '') || null,
        customerDocument: String(formData.get('document') ?? '') || null,
        metadata,
        paymentLinkId: link.id,
        actor: { type: 'public' },
      });
      paymentId = payment.id;
    } catch (err) {
      if (couponId) await db().run('UPDATE coupons SET uses = uses - 1 WHERE id = ? AND uses > 0', [couponId]);
      throw err;
    }
  } catch (err) {
    redirect(`/l/${linkId}?erro=${encodeURIComponent(errorMessage(err))}`);
  }
  redirect(`/pay/${paymentId}`);
}
