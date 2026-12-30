import { notFound, redirect } from 'next/navigation';
import type { CSSProperties } from 'react';
import { CheckoutForm } from '@/components/checkout/checkout-form';
import { PhysicalFooter } from '@/components/checkout/physical-parts';
import { StoreBrand } from '@/components/checkout/store-brand';
import { PixelScripts, loadPixels } from '@/components/pixels';
import { itemsCents, orderTitle } from '@/lib/checkout-api';
import { LIGHT_THEME, themeVars } from '@/lib/checkout-layout';
import { db } from '@/lib/db';
import { hideDocument, hidePhone } from '@/lib/handoff';
import { checkoutStatus, getCheckout } from '@/lib/domain/checkout-api';
import { getSettings } from '@/lib/domain/settings';
import { brandOf, loadStoreBrand } from '@/lib/domain/stores';
import type { MerchantRow } from '@/lib/types';
import { goPayCheckoutAction, payCheckoutAction, resumeCheckoutAction } from './actions';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Checkout', robots: { index: false, follow: false }, referrer: 'no-referrer' as const };

const DEFAULT_ACCENT = '#D9A84E';
const maskCnpj = (d: string) => d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');

/** Checkout criado pela API: o pedido já vem fechado da loja e só aparece a pergunta que ela não fez. */
export default async function ApiCheckoutPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getCheckout(id);
  if (!session) notFound();
  const status = checkoutStatus(session);
  if (status === 'paid') redirect(`/pay/${session.payment!.id}`);
  const [merchant, pixels, settings, store] = await Promise.all([
    db().first<MerchantRow>('SELECT * FROM merchants WHERE id = ?', [session.merchantId]),
    loadPixels(session.merchantId),
    getSettings(),
    loadStoreBrand(session.merchantId, session.order.storeId),
  ]);
  const { order } = session;
  const brand = brandOf(merchant, store);
  const accent = brand.color ?? DEFAULT_ACCENT;
  const { name: brandName, logo } = brand;
  const look = themeVars({ ...LIGHT_THEME, accent }) as CSSProperties;

  if (status === 'expired') {
    return (
      <div className="ck ck-light" style={look}>
        <header className="ck-top"><StoreBrand name={brandName} logo={logo} accent={accent} /></header>
        <div className="ck-wrap ck-narrow">
          <section className="ck-card ck-success">
            <div className="ck-check ck-check-off" aria-hidden="true">!</div>
            <h1 className="ck-title">Este checkout venceu</h1>
            <p>Volte à loja e finalize o pedido de novo.</p>
            {order.returnUrl ? <a className="ck-submit" href={order.returnUrl}>Voltar para a loja</a> : null}
          </section>
        </div>
      </div>
    );
  }

  const cnpj = merchant?.document?.length === 14 ? maskCnpj(merchant.document) : null;
  // A mesma foto em dois itens aparece uma vez só. Cada uma sai pelo nosso endereço, para a animação poder usar.
  const items = order.items.map((item) => ({ ...item, image: item.image && `/api/public/checkout-foto/${session.id}/${order.items.findIndex((x) => x.image === item.image)}` }));
  const photos = [...new Set(items.map((i) => i.image).filter((x): x is string => !!x))];
  const delivery = order.shipping.length > 0;
  // O que o comprador não pode alterar aqui vai para o navegador já com parte dos números escondida.
  const { customer, document } = order.ask;
  const buyer = order.buyer && { ...order.buyer, phone: customer ? order.buyer.phone : '', document: document ? order.buyer.document : '' };
  const seen = { phone: customer ? '' : hidePhone(order.buyer?.phone ?? ''), document: document ? '' : hideDocument(order.buyer?.document ?? '') };
  const props = {
    linkId: session.id,
    accent,
    title: orderTitle(order.items),
    description: null,
    message: null,
    imageUrl: photos[0] ?? null,
    priceCents: itemsCents(order),
    kind: delivery ? ('physical' as const) : null,
    soldOut: false,
    order: { items, discountCents: order.discountCents },
    ask: order.ask,
    seen,
    given: buyer && { at: Date.parse(session.createdAt), buyer },
    brandName,
    brandLogo: logo,
    storeUrl: order.returnUrl ?? merchant?.website ?? null,
    bumps: [],
    guaranteeDays: 0,
    testimonials: [],
    salesCount: null,
    requirePhone: session.needsPhone,
    requireDocument: order.ask.document,
    pixMinutes: settings.paymentTtlMinutes,
    couponField: false,
    pay: goPayCheckoutAction.bind(null, session.id),
  };

  if (delivery) {
    return (
      <div className="ck ck-light" style={look}>
        {order.sample ? <SampleNote /> : null}
        <CheckoutForm
          {...props}
          physical={{ photos, options: [], variants: [], stock: null, shipping: { methods: order.shipping, freeFromCents: null, origin: null } }}
          choice={{ values: [], quantity: 1 }}
          transparent={{ pay: payCheckoutAction.bind(null, session.id), resume: resumeCheckoutAction.bind(null, session.id) }}
          footer={<PhysicalFooter seller={(cnpj && merchant?.legal_name) || brandName} cnpj={cnpj} email={null} whatsapp={null} />}
        />
        <PixelScripts pixels={pixels} />
      </div>
    );
  }
  return (
    <div className="ck ck-light" style={look}>
      {order.sample ? <SampleNote /> : null}
      <header className="ck-top">
        <StoreBrand name={brandName} logo={logo} accent={accent} />
        <span className="ck-secure">🔒 Ambiente seguro</span>
      </header>
      <div className="ck-wrap">
        <CheckoutForm {...props} />
        <footer className="ck-foot">Pagamento processado com segurança · Seus dados são usados apenas para esta compra.</footer>
      </div>
      <PixelScripts pixels={pixels} />
    </div>
  );
}

function SampleNote() {
  return <p className="ck-sample" role="note">Pedido de exemplo. Os dados são fictícios e o Pix não é gerado.</p>;
}
