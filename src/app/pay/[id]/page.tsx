import { notFound } from 'next/navigation';
import QRCode from 'qrcode';
import type { CSSProperties } from 'react';
import { db } from '@/lib/db';
import { getCheckoutLayout, getCheckoutSettings } from '@/lib/domain/checkout';
import { checkoutTheme, themeVars } from '@/lib/checkout-layout';
import { getCheckoutPurchase } from '@/lib/domain/checkout-api';
import { methodLabel } from '@/lib/checkout-api';
import { getOrderItem } from '@/lib/domain/physical';
import { getPaymentChecked } from '@/lib/domain/payments';
import { getProductByLink, getShipping } from '@/lib/domain/products';
import { brandOf, loadStoreBrand } from '@/lib/domain/stores';
import { getProductSettings } from '@/lib/domain/product-shell';
import { orderLoginAction } from '@/app/aluno/actions';
import { CopyButton, StatusPoller, SubmitButton } from '@/components/client-ui';
import { emailProviderStatus } from '@/lib/email';
import { PixCountdown } from '@/components/checkout/pix-countdown';
import { StoreBrand } from '@/components/checkout/store-brand';
import { PixelScripts, loadPixels } from '@/components/pixels';
import { formatBRL, formatDateTime } from '@/lib/util';
import type { MerchantRow } from '@/lib/types';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Pagamento', robots: { index: false, follow: false } };

const DEFAULT_ACCENT = '#D9A84E';
const maskEmail = (e: string) => e.replace(/^(.{1,2})[^@]*/, '$1***');

export default async function CheckoutPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ origem?: string }> }) {
  const [{ id }, { origem }] = await Promise.all([params, searchParams]);
  // Conferência imediata no parceiro (Efí): a página atualiza a cada 5 s enquanto o Pix está pendente.
  const payment = await getPaymentChecked(id);
  if (!payment) notFound();

  const [merchant, custom, product, shipping, pixels, item, layout, bought] = await Promise.all([
    db().first<MerchantRow>('SELECT * FROM merchants WHERE id = ?', [payment.merchant_id]),
    payment.payment_link_id ? getCheckoutSettings(payment.payment_link_id) : null,
    payment.payment_link_id ? getProductByLink(payment.payment_link_id) : undefined,
    getShipping(payment.id),
    loadPixels(payment.merchant_id),
    getOrderItem(payment.id),
    payment.payment_link_id ? getCheckoutLayout(payment.payment_link_id) : null,
    payment.payment_link_id ? null : getCheckoutPurchase(payment.id),
  ]);
  const ps = product ? await getProductSettings(product.id, product.kind) : null;
  const members = ps?.delivery === 'members';
  const upsell = ps?.upsell_link_id ? await db().first<{ id: string; name: string; amount_cents: number }>('SELECT id, name, amount_cents FROM payment_links WHERE id = ? AND active = 1 AND merchant_id = ?', [ps.upsell_link_id, payment.merchant_id]) : null;
  const brand = brandOf(merchant, await loadStoreBrand(payment.merchant_id, bought?.order.storeId));
  const accent = custom?.accent_color ?? brand.color ?? DEFAULT_ACCENT;
  const theme = checkoutTheme(layout, product?.kind === 'physical' || !!bought, accent);
  const brandName = brand.name;
  const qr = payment.status === 'pending' ? await QRCode.toString(payment.pix_code, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }) : null;
  const orderNo = payment.id.replace(/^pay_/, '').slice(0, 8).toUpperCase();

  return (
    <div className={`ck${theme?.mode === 'light' ? ' ck-light' : ''}`} style={(theme ? themeVars(theme) : { '--ck-accent': accent, '--orange': accent }) as CSSProperties}>
      <header className="ck-top">
        <StoreBrand name={brandName} logo={brand.logo} accent={accent} />
        <span className="ck-secure">Pedido #{orderNo}</span>
      </header>

      <div className="ck-wrap ck-narrow">
        {payment.status === 'pending' && qr ? (
          <section className="ck-card ck-pix">
            <div className="ck-pix-head">
              <div>
                <div className="ck-kicker">Falta pouco</div>
                <h1 className="ck-title">Pague com Pix para concluir</h1>
              </div>
              <div className="ck-pix-timer">
                <small>Expira em</small>
                <PixCountdown expiresAt={payment.expires_at} />
              </div>
            </div>
            <div className="ck-pix-amount">{formatBRL(payment.amount_cents)}</div>
            <div className="ck-pix-body">
              <div className="ck-qr" dangerouslySetInnerHTML={{ __html: qr }} aria-label="QR Code Pix" />
              <ol className="ck-howto">
                <li>Abra o app do seu banco e escolha <b>Pix</b>.</li>
                <li>Escaneie o QR Code ou use o <b>Pix copia e cola</b>.</li>
                <li>Confirme o pagamento. Esta tela atualiza sozinha.</li>
              </ol>
            </div>
            <div className="ck-code">
              <code>{payment.pix_code}</code>
            </div>
            <CopyButton text={payment.pix_code} label="Copiar código Pix" className="ck-submit" />
            {custom?.message ? <p className="ck-desc ck-note" style={{ marginTop: 14 }}>{custom.message}</p> : null}
            <div className="ck-waiting"><span className="ck-dot" aria-hidden="true" /> Aguardando pagamento <StatusPoller active intervalMs={4000} /></div>
          </section>
        ) : null}

        {payment.status === 'paid' ? (
          <section className="ck-card ck-success">
            <div className="ck-check" aria-hidden="true">✓</div>
            <h1 className="ck-title">Pagamento confirmado!</h1>
            <p>{custom?.success_message || `Obrigado, ${payment.customer_name.split(' ')[0]}. Recebemos ${formatBRL(payment.amount_cents)} em ${formatDateTime(payment.paid_at)}.`}</p>

            {product?.kind === 'digital' && (members || product.access_url) ? (
              <div className="ck-access">
                <strong>Seu acesso está liberado</strong>
                {!members && product.access_note ? <p>{product.access_note}</p> : null}
                {members ? (
                  <form action={orderLoginAction}>
                    <input type="hidden" name="paymentId" value={payment.id} />
                    <SubmitButton className="ck-submit" pendingLabel="Entrando…">Entrar na área de membros</SubmitButton>
                  </form>
                ) : (
                  <a className="ck-submit" href={product.access_url!} target="_blank" rel="noopener noreferrer">Acessar {product.name}</a>
                )}
                {emailProviderStatus().configured && payment.customer_email ? <p className="ck-access-mail">O acesso também vai para o seu e-mail ({maskEmail(payment.customer_email)}). Se não achar, olhe o spam.</p> : null}
              </div>
            ) : null}

            {upsell ? (
              <div className="ck-access" style={{ borderStyle: 'dashed' }}>
                <div className="ck-kicker">Oferta especial</div>
                <strong>{ps?.upsell_title || `Aproveite também: ${upsell.name}`}</strong>
                <a className="ck-submit" href={`/l/${upsell.id}`}>Quero por {formatBRL(upsell.amount_cents)}</a>
              </div>
            ) : null}

            {ps?.thankyou_url ? (
              <a className="ck-link" style={{ display: 'inline-block', marginTop: 14 }} href={ps.thankyou_url} target="_blank" rel="noopener noreferrer">Continuar para a página do produtor</a>
            ) : null}

            {bought?.method ? (
              <div className="ck-access">
                <strong>A loja já está com o seu pedido</strong>
                <p>Entrega em {bought.buyer.street}, {bought.buyer.number}{bought.buyer.complement ? ` (${bought.buyer.complement})` : ''}, {bought.buyer.district}, {bought.buyer.city}/{bought.buyer.state}.</p>
                <p>{methodLabel(bought.method)}.</p>
              </div>
            ) : null}
            {bought?.order.returnUrl ? <a className="ck-submit" style={{ marginTop: 14 }} href={bought.order.returnUrl}>Voltar para a loja</a> : null}

            {shipping ? (
              <div className="ck-access">
                <ol className="ck-track">
                  <li className="on">Pago</li>
                  <li className={shipping.status === 'pending' ? 'now' : 'on'}>Em preparação</li>
                  <li className={shipping.status === 'pending' ? '' : shipping.status === 'delivered' ? 'on' : 'now'}>Enviado</li>
                </ol>
                <strong>{shipping.status === 'pending' ? 'Seu pedido está sendo preparado' : 'Seu pedido foi enviado'}</strong>
                <p>
                  Entrega em {shipping.street}, {shipping.number}{shipping.complement ? ` (${shipping.complement})` : ''}, {shipping.district}, {shipping.city}/{shipping.state}.
                </p>
                {item?.shipping_method ? <p>{[item.shipping_method, item.shipping_deadline].filter(Boolean).join(': ')}.</p> : null}
                {shipping.tracking_code ? <p>Código de rastreio: <b className="mono">{shipping.tracking_code}</b></p> : null}
              </div>
            ) : null}

          </section>
        ) : null}

        {payment.status === 'expired' || payment.status === 'refunded' ? (
          <section className="ck-card ck-success">
            <div className="ck-check ck-check-off" aria-hidden="true">!</div>
            <h1 className="ck-title">{payment.status === 'expired' ? 'Este Pix expirou' : 'Pagamento estornado'}</h1>
            <p>{payment.status === 'expired' ? 'O código venceu antes do pagamento.' : 'O valor foi devolvido ao comprador.'}</p>
            {payment.status === 'expired' && payment.payment_link_id ? (
              <a className="ck-submit" href={`/l/${payment.payment_link_id}`}>Gerar um novo Pix</a>
            ) : null}
            {payment.status === 'expired' && bought ? <a className="ck-submit" href={`/c/${bought.checkoutId}`}>Gerar um novo Pix</a> : null}
          </section>
        ) : null}

        <div className="ck-card ck-order">
          <div className="ck-kicker">Resumo</div>
          <dl className="ck-lines">
            <div><dt>{payment.description ?? 'Pedido'}</dt><dd>{formatBRL(payment.amount_cents)}</dd></div>
            <div><dt>Comprador</dt><dd style={{ fontFamily: "inherit" }}>{payment.customer_name}</dd></div>
          </dl>
        </div>
        <footer className="ck-foot">
          Pagamento processado com segurança via Pix.
          {ps?.support_email || ps?.support_whatsapp ? (
            <div className="ck-support">
              {ps.support_email ? <a href={`mailto:${ps.support_email}`}>Suporte: {ps.support_email}</a> : null}
              {ps.support_whatsapp ? <a href={`https://wa.me/${ps.support_whatsapp}`} target="_blank" rel="noopener noreferrer">WhatsApp de suporte</a> : null}
            </div>
          ) : null}
        </footer>
      </div>
      <PixelScripts
        pixels={pixels}
        // Quem vem do checkout com o Pix na própria página já teve a compra contada lá.
        purchase={payment.status === 'paid' && origem !== 'checkout' ? { orderId: payment.id, valueCents: payment.amount_cents } : undefined}
      />
    </div>
  );
}
