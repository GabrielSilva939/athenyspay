import { pixNeeds } from '@/lib/domain/pix-route';
import { notFound } from 'next/navigation';
import { requireMerchant } from '@/lib/auth';
import { db } from '@/lib/db';
import { getCheckoutExtras, getCheckoutLayout, getCheckoutSettings } from '@/lib/domain/checkout';
import { listOrderBumps } from '@/lib/domain/growth';
import { getPerks } from '@/lib/domain/perks';
import { NO_PERKS } from '@/lib/physical';
import { loadPhysicalOffer } from '@/lib/domain/physical';
import { getProductByLink, isSoldOut } from '@/lib/domain/products';
import { getProductSettings } from '@/lib/domain/product-shell';
import { getSettings } from '@/lib/domain/settings';
import { DEFAULT_LAYOUT, checkoutTheme } from '@/lib/checkout-layout';
import { CheckoutBuilder } from '@/components/checkout/builder';
import { saveLayoutAction } from './actions';
import { uploadImageAction } from '../actions';
import type { PaymentLinkRow } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Personalizar checkout' };

export default async function CheckoutBuilderPage({ params }: { params: Promise<{ linkId: string }> }) {
  const { merchant } = await requireMerchant();
  const { linkId } = await params;
  const link = await db().first<PaymentLinkRow>('SELECT * FROM payment_links WHERE id = ? AND merchant_id = ?', [linkId, merchant.id]);
  if (!link) notFound();
  const [custom, extras, bumps, product, layout, settings] = await Promise.all([
    getCheckoutSettings(link.id),
    getCheckoutExtras(link.id),
    listOrderBumps(link.id),
    getProductByLink(link.id),
    getCheckoutLayout(link.id),
    getSettings(),
  ]);
  const [ps, physical, perks, needs] = await Promise.all([
    product ? getProductSettings(product.id, product.kind) : null,
    product?.kind === 'physical' ? loadPhysicalOffer(product, extras.image_url) : null,
    product?.kind === 'physical' ? getPerks(link.id) : NO_PERKS,
    pixNeeds(merchant.id),
  ]);
  const backHref = product ? `/dashboard/produtos/${product.id}/checkout` : `/dashboard/checkout/${link.id}`;
  // Sem página montada, produto físico começa do visual claro que o comprador já vê.
  const brandColor = merchant.brand_color && merchant.brand_color !== '#ff7a00' ? merchant.brand_color : '#d9a84e';
  const initial = layout ?? { ...DEFAULT_LAYOUT, theme: checkoutTheme(null, !!physical, custom?.accent_color ?? brandColor) ?? DEFAULT_LAYOUT.theme };

  return (
    <CheckoutBuilder
      linkId={link.id}
      name={product && product.link_id !== link.id ? `${product.name} · ${link.description || link.name}` : link.name}
      backHref={backHref}
      initial={initial}
      hasWhatsapp={!!ps?.support_whatsapp}
      save={saveLayoutAction.bind(null, link.id)}
      upload={uploadImageAction.bind(null, link.id)}
      preview={{
        linkId: link.id,
        accent: initial.theme.accent,
        title: custom?.headline || link.name,
        description: product?.description ?? link.description,
        message: custom?.message ?? null,
        imageUrl: extras.image_url ?? product?.image_url ?? null,
        priceCents: link.amount_cents,
        kind: product?.kind ?? null,
        soldOut: product ? isSoldOut(product) : false,
        physical,
        perks,
        brandName: merchant.brand_name,
        brandLogo: merchant.brand_logo_url ?? null,
        bumps: bumps.map((b) => ({ id: b.id, title: b.title, description: b.description, amountCents: b.amount_cents, photo: b.photo })),
        guaranteeDays: extras.guarantee_days || ps?.guarantee_days || 0,
        testimonials: extras.testimonials,
        salesCount: null,
        requirePhone: extras.require_phone || needs.phone,
        requireDocument: extras.require_document || needs.payer,
        pixMinutes: settings.paymentTtlMinutes,
        needsAddress: !!ps?.request_address,
        confirmEmail: !!ps?.confirm_email,
        couponField: ps ? ps.coupon_field : true,
        exitPopup: null,
      }}
    />
  );
}
