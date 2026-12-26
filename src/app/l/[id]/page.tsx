import { notFound } from 'next/navigation';
import type { CSSProperties } from 'react';
import { db } from '@/lib/db';
import { getActivePaymentLink } from '@/lib/domain/links';
import { listOrderBumps } from '@/lib/domain/growth';
import { getCheckoutExtras, getCheckoutLayout, getCheckoutSettings, recentBuyers, recentSalesCount } from '@/lib/domain/checkout';
import { themeVars } from '@/lib/checkout-layout';
import { BuyerToasts, ChatBubble, RowsView } from '@/components/checkout/blocks';
import { getProductByLink, isSoldOut } from '@/lib/domain/products';
import { getSettings } from '@/lib/domain/settings';
import { getProductSettings, videoEmbed } from '@/lib/domain/product-shell';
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
  const ps = product ? await getProductSettings(product.id, product.kind) : null;
  const video = videoEmbed(ps?.video_url ?? null);
  const guarantee = extras.guarantee_days || ps?.guarantee_days || 0;
  const salesCount = extras.show_sales_count ? await recentSalesCount(link.id) : 0;
  const layout = await getCheckoutLayout(link.id);
  const split = layout ? layout.rows.findIndex((r) => r.kind === 'checkout') : -1;
  const before = layout ? layout.rows.slice(0, split) : [];
  const after = layout ? layout.rows.slice(split + 1) : [];
  const buyers = layout?.theme.notifications ? await recentBuyers(link.id) : [];

  // Cor antiga padrão (laranja) dá lugar ao ouro Athenys; uma cor escolhida pelo lojista é mantida.
  const merchantColor = merchant?.brand_color && merchant.brand_color !== '#ff7a00' ? merchant.brand_color : DEFAULT_ACCENT;
  const accent = custom?.accent_color ?? merchantColor;
  const brandName = merchant?.brand_name ?? 'Loja';

  return (
    <div
      className={`ck${layout?.theme.mode === 'light' ? ' ck-light' : ''}`}
      style={(layout ? themeVars(layout.theme) : { '--ck-accent': accent, '--orange': accent }) as CSSProperties}
    >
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
        {video ? (
          <div className="ck-video">
            {video.type === 'iframe' ? (
              <iframe src={video.src} title="Vídeo" allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
            ) : (
              <video src={video.src} controls playsInline preload="metadata" />
            )}
          </div>
        ) : null}
        {extras.banner_url ? <img className="ck-banner" src={extras.banner_url} alt="" /> : null}
        <RowsView rows={before} />
        <CheckoutForm
          linkId={link.id}
          accent={accent}
          title={custom?.headline || link.name}
          description={product?.description ?? link.description}
          message={custom?.message ?? null}
          imageUrl={extras.image_url ?? product?.image_url ?? null}
          priceCents={link.amount_cents}
          kind={product?.kind ?? null}
          shippingCents={product?.shipping_cents ?? 0}
          soldOut={product ? isSoldOut(product) : false}
          stockLeft={product?.kind === 'physical' ? product.stock : null}
          bumps={bumps.map((b) => ({ id: b.id, title: b.title, description: b.description, amountCents: b.amount_cents }))}
          guaranteeDays={guarantee}
          testimonials={extras.testimonials}
          salesCount={salesCount || null}
          requirePhone={extras.require_phone}
          requireDocument={extras.require_document}
          pixMinutes={settings.paymentTtlMinutes}
          needsAddress={!!ps?.request_address}
          confirmEmail={!!ps?.confirm_email}
          couponField={ps ? ps.coupon_field : true}
          bumpStyle={layout?.theme.bump ?? 'destaque'}
          exitPopup={ps?.exit_enabled && ps.exit_coupon ? { title: ps.exit_title || 'Espere! Temos um desconto para você', code: ps.exit_coupon } : null}
          pay={payLinkAction.bind(null, link.id)}
          previewCoupon={previewCouponAction.bind(null, link.id)}
        />
        <RowsView rows={after} />
        <footer className="ck-foot">
          {ps?.producer_name ? <>Vendido por <b>{ps.producer_name}</b> · </> : null}
          Pagamento processado com segurança · Seus dados são usados apenas para esta compra.
          {ps?.support_email || ps?.support_whatsapp ? (
            <div className="ck-support">
              {ps.support_email ? <a href={`mailto:${ps.support_email}`}>Suporte: {ps.support_email}</a> : null}
              {ps.support_whatsapp ? <a href={`https://wa.me/${ps.support_whatsapp}`} target="_blank" rel="noopener noreferrer">WhatsApp de suporte</a> : null}
            </div>
          ) : null}
        </footer>
      </div>
      {buyers.length ? <BuyerToasts buyers={buyers} /> : null}
      {layout?.theme.chat && ps?.support_whatsapp ? <ChatBubble whatsapp={ps.support_whatsapp} /> : null}
      <PixelScripts pixels={pixels} />
    </div>
  );
}
