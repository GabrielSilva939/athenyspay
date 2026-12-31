import { pixNeeds } from '@/lib/domain/pix-route';
import { notFound } from 'next/navigation';
import { requireMerchant } from '@/lib/auth';
import { db } from '@/lib/db';
import { getCheckoutExtras, getCheckoutLayout, getCheckoutSettings, recentSalesCount } from '@/lib/domain/checkout';
import { listOrderBumps } from '@/lib/domain/growth';
import { getPerks } from '@/lib/domain/perks';
import { loadPhysicalOffer } from '@/lib/domain/physical';
import { getProductByLink, isSoldOut } from '@/lib/domain/products';
import { getProductSettings } from '@/lib/domain/product-shell';
import { getSettings } from '@/lib/domain/settings';
import { CheckoutEditor } from '@/components/checkout/editor';
import { NO_PERKS } from '@/lib/physical';
import { appUrl } from '@/lib/util';
import type { PaymentLinkRow } from '@/lib/types';
import { canOperate } from '@/lib/domain/users';
import { addBumpAction, removeBumpAction, saveCheckoutAction, uploadImageAction } from './actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Editar checkout' };

export default async function CheckoutEditorPage({ params }: { params: Promise<{ linkId: string }> }) {
  const { merchant } = await requireMerchant();
  const { linkId } = await params;
  const link = await db().first<PaymentLinkRow>('SELECT * FROM payment_links WHERE id = ? AND merchant_id = ?', [linkId, merchant.id]);
  if (!link) notFound();
  const [custom, extras, bumps, product, layout, settings, salesCount] = await Promise.all([
    getCheckoutSettings(link.id),
    getCheckoutExtras(link.id),
    listOrderBumps(link.id),
    getProductByLink(link.id),
    getCheckoutLayout(link.id),
    getSettings(),
    recentSalesCount(link.id),
  ]);
  const [ps, physical, perks, needs] = await Promise.all([
    product ? getProductSettings(product.id, product.kind) : null,
    product?.kind === 'physical' ? loadPhysicalOffer(product) : null,
    product?.kind === 'physical' ? getPerks(link.id) : NO_PERKS,
    pixNeeds(merchant.id),
  ]);
  // Mesma regra do checkout público: a laranja antiga dá lugar ao ouro Athenys.
  const brandColor = merchant.brand_color && merchant.brand_color !== '#ff7a00' ? merchant.brand_color : '#D9A84E';

  return (
    <CheckoutEditor
      link={{ id: link.id, name: link.name, active: !!link.active, url: `${appUrl()}/l/${link.id}` }}
      back={product ? { href: `/dashboard/produtos/${product.id}/checkout`, label: product.name, store: `/dashboard/produtos/${product.id}/loja` } : { href: '/dashboard/links', label: 'Links de pagamento' }}
      canEdit={canOperate(merchant)}
      brand={{ name: merchant.brand_name, logo: merchant.brand_logo_url, color: brandColor }}
      layout={layout}
      salesCount={salesCount}
      productGuarantee={ps?.guarantee_days ?? 0}
      initial={{
        headline: custom?.headline ?? '',
        message: custom?.message ?? '',
        successMessage: custom?.success_message ?? '',
        accentColor: custom?.accent_color ?? '',
        imageUrl: extras.image_url ?? '',
        bannerUrl: extras.banner_url ?? '',
        timerMinutes: extras.timer_minutes,
        timerText: extras.timer_text ?? '',
        guaranteeDays: extras.guarantee_days,
        testimonials: extras.testimonials,
        showSalesCount: extras.show_sales_count,
        requirePhone: extras.require_phone || needs.phone,
        requireDocument: extras.require_document || needs.payer,
        notice: perks.notice,
        pixPercent: perks.pixPercent,
        giftTitle: perks.gift?.title ?? '',
        giftPhoto: perks.gift?.photo ?? '',
        giftFrom: perks.gift ? (perks.gift.fromCents / 100).toFixed(2).replace('.', ',') : '',
      }}
      preview={{
        linkId: link.id,
        description: product?.description ?? link.description,
        imageUrl: product?.image_url ?? null,
        priceCents: link.amount_cents,
        kind: product?.kind ?? null,
        soldOut: product ? isSoldOut(product) : false,
        physical,
        brandName: merchant.brand_name,
        brandLogo: merchant.brand_logo_url ?? null,
        bumps: bumps.map((b) => ({ id: b.id, title: b.title, description: b.description, amountCents: b.amount_cents, photo: b.photo })),
        pixMinutes: settings.paymentTtlMinutes,
        needsAddress: !!ps?.request_address,
        confirmEmail: !!ps?.confirm_email,
        couponField: ps ? ps.coupon_field : true,
        exitPopup: null,
      }}
      save={saveCheckoutAction.bind(null, link.id)}
      addBump={addBumpAction.bind(null, link.id)}
      upload={uploadImageAction.bind(null, link.id)}
      removeBump={removeBumpAction.bind(null, link.id)}
    />
  );
}
