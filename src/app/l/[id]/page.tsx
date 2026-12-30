import { pixNeeds } from '@/lib/domain/pix-route';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import type { CSSProperties } from 'react';
import { db } from '@/lib/db';
import { getActivePaymentLink } from '@/lib/domain/links';
import { listOrderBumps } from '@/lib/domain/growth';
import { getCheckoutExtras, getCheckoutLayout, getCheckoutSettings, recentBuyers, recentSalesCount } from '@/lib/domain/checkout';
import { checkoutTheme, takeLeadTimer, themeVars, type BarTimer } from '@/lib/checkout-layout';
import { PhysicalFooter } from '@/components/checkout/physical-parts';
import { BuyerToasts, ChatBubble, RowsView } from '@/components/checkout/blocks';
import { loadPhysicalOffer } from '@/lib/domain/physical';
import { getPerks } from '@/lib/domain/perks';
import { NO_PERKS, choiceFromLink } from '@/lib/physical';
import { getProductByLink, isSoldOut } from '@/lib/domain/products';
import { BUYER_COOKIE, unpackHandoff } from '@/lib/handoff';
import { getSettings } from '@/lib/domain/settings';
import { getProductSettings, videoEmbed } from '@/lib/domain/product-shell';
import { PixelScripts, loadPixels } from '@/components/pixels';
import { StoreBrand } from '@/components/checkout/store-brand';
import { CheckoutForm, OfferTimer } from '@/components/checkout/checkout-form';
import { payLinkAction, payTransparentAction, previewCouponAction, resumePixAction } from './actions';
import type { MerchantRow } from '@/lib/types';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Checkout', robots: { index: false, follow: false } };

const DEFAULT_ACCENT = '#D9A84E';
const maskCnpj = (d: string) => d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');

export default async function PaymentLinkPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ id }, query, jar] = await Promise.all([params, searchParams, cookies()]);
  const link = await getActivePaymentLink(id);
  if (!link) notFound();
  const [merchant, custom, extras, bumps, pixels, product, settings, layout] = await Promise.all([
    db().first<MerchantRow>('SELECT * FROM merchants WHERE id = ?', [link.merchant_id]),
    getCheckoutSettings(link.id),
    getCheckoutExtras(link.id),
    listOrderBumps(link.id),
    loadPixels(link.merchant_id),
    getProductByLink(link.id),
    getSettings(),
    getCheckoutLayout(link.id),
  ]);
  if (product && !product.active) notFound();
  const [ps, salesCount, buyers, physical, perks, needs] = await Promise.all([
    product ? getProductSettings(product.id, product.kind) : null,
    extras.show_sales_count ? recentSalesCount(link.id) : 0,
    layout?.theme.notifications ? recentBuyers(link.id) : [],
    product?.kind === 'physical' ? loadPhysicalOffer(product, extras.image_url) : null,
    product?.kind === 'physical' ? getPerks(link.id) : NO_PERKS,
    pixNeeds(link.merchant_id),
  ]);
  const video = videoEmbed(ps?.video_url ?? null);
  const guarantee = extras.guarantee_days || ps?.guarantee_days || 0;
  const split = layout ? layout.rows.findIndex((r) => r.kind === 'checkout') : -1;
  const linkTimer: BarTimer | null = extras.timer_minutes > 0 ? { storage: `ath_timer_${link.id}`, minutes: extras.timer_minutes, text: extras.timer_text ?? '' } : null;
  // No produto físico só há uma barra de contador: a do link ou a que abre a página montada.
  const lead = physical && layout && !linkTimer ? takeLeadTimer(layout.rows.slice(0, split)) : null;
  const before = lead?.rows ?? (layout ? layout.rows.slice(0, split) : []);
  const after = layout ? layout.rows.slice(split + 1) : [];

  // Cor antiga padrão (laranja) dá lugar ao ouro Athenys; uma cor escolhida pelo lojista é mantida.
  const merchantColor = merchant?.brand_color && merchant.brand_color !== '#ff7a00' ? merchant.brand_color : DEFAULT_ACCENT;
  const accent = custom?.accent_color ?? merchantColor;
  const brandName = merchant?.brand_name ?? 'Loja';
  const theme = checkoutTheme(layout, !!physical, accent);
  const cnpj = merchant?.document?.length === 14 ? maskCnpj(merchant.document) : null;

  const shared = {
    linkId: link.id,
    accent: accent,
    title: custom?.headline || link.name,
    description: product?.description ?? link.description,
    message: custom?.message ?? null,
    imageUrl: extras.image_url ?? product?.image_url ?? null,
    priceCents: link.amount_cents,
    kind: product?.kind ?? null,
    soldOut: product ? isSoldOut(product) : false,
    physical: physical,
    choice: physical ? choiceFromLink(physical.options, query) : undefined,
    given: unpackHandoff(jar.get(BUYER_COOKIE)?.value),
    brandName: brandName,
    brandLogo: merchant?.brand_logo_url ?? null,
    storeUrl: ps?.sales_page_url ?? merchant?.website ?? null,
    transparent: physical ? { pay: payTransparentAction.bind(null, link.id), resume: resumePixAction.bind(null, link.id) } : undefined,
    bumps: bumps.map((b) => ({ id: b.id, title: b.title, description: b.description, amountCents: b.amount_cents, photo: b.photo })),
    guaranteeDays: guarantee,
    testimonials: extras.testimonials,
    salesCount: salesCount || null,
    requirePhone: extras.require_phone || needs.phone,
    requireDocument: extras.require_document || needs.payer,
    pixMinutes: settings.paymentTtlMinutes,
    needsAddress: !!ps?.request_address,
    confirmEmail: !!ps?.confirm_email,
    couponField: ps ? ps.coupon_field : true,
    bumpStyle: layout?.theme.bump ?? 'destaque',
    exitPopup: ps?.exit_enabled && ps.exit_coupon ? { title: ps.exit_title || 'Espere! Temos um desconto para você', code: ps.exit_coupon } : null,
    pay: payLinkAction.bind(null, link.id),
    previewCoupon: previewCouponAction.bind(null, link.id),
  };
  const intro = (
    <>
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
    </>
  );
  const extrasView = (
    <>
      {buyers.length ? <BuyerToasts buyers={buyers} /> : null}
      {layout?.theme.chat && ps?.support_whatsapp ? <ChatBubble whatsapp={ps.support_whatsapp} /> : null}
      <PixelScripts pixels={pixels} />
    </>
  );
  const look = (theme ? themeVars(theme) : { '--ck-accent': accent, '--orange': accent }) as CSSProperties;

  if (physical) {
    return (
      <div className={`ck${theme?.mode === 'light' ? ' ck-light' : ''}`} style={look}>
        <CheckoutForm
          {...shared}
          perks={perks}
          timer={linkTimer ?? lead?.timer ?? null}
          top={video || extras.banner_url || before.length ? intro : null}
          bottom={after.length ? <RowsView rows={after} /> : null}
          footer={<PhysicalFooter seller={(cnpj && merchant?.legal_name) || ps?.producer_name || brandName} cnpj={cnpj} email={ps?.support_email ?? null} whatsapp={ps?.support_whatsapp ?? null} />}
        />
        {extrasView}
      </div>
    );
  }

  return (
    <div className={`ck${theme?.mode === 'light' ? ' ck-light' : ''}`} style={look}>
      {linkTimer ? <OfferTimer linkId={link.id} minutes={linkTimer.minutes} text={linkTimer.text} /> : null}
      <header className="ck-top">
        <StoreBrand name={brandName} logo={merchant?.brand_logo_url ?? null} accent={accent} />
        <span className="ck-secure">🔒 Ambiente seguro</span>
      </header>
      <div className="ck-wrap">
        {intro}
        <CheckoutForm {...shared} />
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
      {extrasView}
    </div>
  );
}
