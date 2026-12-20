import { notFound } from 'next/navigation';
import type { CSSProperties } from 'react';
import { db } from '@/lib/db';
import { getActivePaymentLink } from '@/lib/domain/links';
import { listOrderBumps } from '@/lib/domain/growth';
import { getCheckoutExtras, getCheckoutSettings, recentSalesCount } from '@/lib/domain/checkout';
import { getProductByLink, isSoldOut } from '@/lib/domain/products';
import { getSettings } from '@/lib/domain/settings';
import { PixelScripts, loadPixels } from '@/components/pixels';
import { CheckoutForm, OfferTimer } from '@/components/checkout/checkout-form';
import { payLinkAction, previewCouponAction } from './actions';
import type { MerchantRow } from '@/lib/types';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Checkout', robots: { index: false, follow: false } };

const DEFAULT_ACCENT = '#D9A84E';

export default async function PaymentLinkPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const link = await getActivePaymentLink(id);
  if (!link) notFound();
  const [merchant, custom, extras, bumps, pixels, product, settings] = await Promise.all([
    db().first<MerchantRow>('SELECT * FROM merchants WHERE id = ?', [link.merchant_id]),
    getCheckoutSettings(link.id),
    getCheckoutExtras(link.id),
    listOrderBumps(link.id),
    loadPixels(link.merchant_id),
    getProductByLink(link.id),
    getSettings(),
  ]);
  if (product && !product.active) notFound();
  const salesCount = extras.show_sales_count ? await recentSalesCount(link.id) : 0;

  // Cor antiga padrão (laranja) dá lugar ao ouro Athenys; uma cor escolhida pelo lojista é mantida.
  const merchantColor = merchant?.brand_color && merchant.brand_color !== '#ff7a00' ? merchant.brand_color : DEFAULT_ACCENT;
  const accent = custom?.accent_color ?? merchantColor;
  const brandName = merchant?.brand_name ?? 'Loja';

  return (
    <div className="ck" style={{ '--ck-accent': accent, '--orange': accent } as CSSProperties}>
      {extras.timer_minutes > 0 ? <OfferTimer linkId={link.id} minutes={extras.timer_minutes} text={extras.timer_text} /> : null}
      <header className="ck-top">
        <div className="ck-brand">
          <div className="ck-logo" style={{ background: merchant?.brand_logo_url ? 'transparent' : accent }}>
            {merchant?.brand_logo_url ? <img src={merchant.brand_logo_url} alt="" /> : brandName.slice(0, 1).toUpperCase()}
          </div>
          <strong>{brandName}</strong>
        </div>
        <span className="ck-secure">🔒 Ambiente seguro</span>
      </header>

      <div className="ck-wrap">
        {extras.banner_url ? <img className="ck-banner" src={extras.banner_url} alt="" /> : null}
        <CheckoutForm
          linkId={link.id}
          accent={accent}
          title={custom?.headline || link.name}
          description={product?.description ?? link.description}
          message={custom?.message ?? null}
          imageUrl={product?.image_url ?? null}
          priceCents={link.amount_cents}
          kind={product?.kind ?? null}
          shippingCents={product?.shipping_cents ?? 0}
          soldOut={product ? isSoldOut(product) : false}
          stockLeft={product?.kind === 'physical' ? product.stock : null}
          bumps={bumps.map((b) => ({ id: b.id, title: b.title, description: b.description, amountCents: b.amount_cents }))}
          guaranteeDays={extras.guarantee_days}
          testimonials={extras.testimonials}
          salesCount={salesCount || null}
          requirePhone={extras.require_phone}
          requireDocument={extras.require_document}
          pixMinutes={settings.paymentTtlMinutes}
          pay={payLinkAction.bind(null, link.id)}
          previewCoupon={previewCouponAction.bind(null, link.id)}
        />
        <footer className="ck-foot">
          Pagamento processado com segurança · Seus dados são usados apenas para esta compra.
        </footer>
      </div>
      <PixelScripts pixels={pixels} />
    </div>
  );
}
