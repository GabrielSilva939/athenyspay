import Link from 'next/link';
import { notFound } from 'next/navigation';
import QRCode from 'qrcode';
import { requireMerchant } from '@/lib/auth';
import { getPaymentForMerchant } from '@/lib/domain/payments';
import { routeOfPayment } from '@/lib/domain/pix-route';
import { getPaymentTimeline } from '@/lib/domain/timeline';
import { getCheckoutPurchase } from '@/lib/domain/checkout-api';
import { storeOfPayment } from '@/lib/domain/stores';
import { getOrderItem } from '@/lib/domain/physical';
import { getShipping } from '@/lib/domain/products';
import { deliveryState } from '@/lib/domain/delivery';
import { simulationEnabled } from '@/lib/domain/settings';
import { CopyButton, StatusPoller } from '@/components/client-ui';
import { RefundButton } from '@/components/charge-tools';
import { DeliveryPanel } from '@/components/delivery-panel';
import { Flash, Money, PaymentBadge } from '@/components/ui';
import { formatBRL, formatDateTime, maskDocument } from '@/lib/util';
import { simulatePaymentAction } from '../../actions';
import type { PaymentRow } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function PaymentDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; erro?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { merchant } = await requireMerchant();
  const p = await getPaymentForMerchant(merchant.id, id);
  if (!p) notFound();

  const payment = p as PaymentRow;
  const [qr, timeline, delivery, item, shipped, bought, store, route] = await Promise.all([
    payment.status === 'pending' ? QRCode.toString(payment.pix_code, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }) : null,
    getPaymentTimeline(merchant.id, payment.id),
    deliveryState(merchant.id, payment),
    getOrderItem(payment.id),
    getShipping(payment.id),
    payment.payment_link_id ? null : getCheckoutPurchase(payment.id),
    payment.payment_link_id ? null : storeOfPayment(payment.id),
    routeOfPayment(payment.id),
  ]);
  const address = shipped ?? (bought?.method ? bought.buyer : null);
  const canSimulate = payment.status === 'pending' && simulationEnabled();

  const meta = (payment.metadata ? JSON.parse(payment.metadata) : {}) as Record<string, string>;
  const status = payment.status;
  const facts: [string, React.ReactNode][] = [
    ['Taxa', <Money key="t" cents={payment.fee_cents} />],
    [status === 'paid' ? 'Você recebeu' : 'Líquido', <Money key="l" cents={payment.amount_cents - payment.fee_cents} />],
    ['Descrição', payment.description ?? '—'],
    ...(store ? [['Loja', store.name] as [string, string]] : []),
    ...(item?.variant ? [['Variação', item.variant] as [string, string]] : []),
    ...(item ? [['Quantidade', String(item.quantity)], ['Frete', [item.shipping_method, item.shipping_deadline, item.shipping_cents ? formatBRL(item.shipping_cents) : 'grátis'].filter(Boolean).join(', ')]] as [string, string][] : []),
    ...(bought?.order.reference ? [['Pedido na loja', bought.order.reference] as [string, string]] : []),
    ...(bought?.method ? [['Frete', [meta.shipping_method, bought.method.cents ? formatBRL(bought.method.cents) : 'grátis'].filter(Boolean).join(', ')] as [string, string]] : []),
    ...(bought?.order.discountCents ? [['Desconto da loja', formatBRL(bought.order.discountCents)] as [string, string]] : []),
    ...(meta.gift ? [['Brinde', `${meta.gift} (envie junto com o pedido)`] as [string, string]] : []),
    ...(meta.pix_discount_cents ? [['Desconto no Pix', formatBRL(Number(meta.pix_discount_cents))] as [string, string]] : []),
    ...(meta.company ? [['Empresa', meta.company] as [string, string]] : []),
    ...(address ? [['Entregar em', `${address.street}, ${address.number}${address.complement ? ` (${address.complement})` : ''}, ${address.district}, ${address.city}/${address.state}, CEP ${address.zip.replace(/^(\d{5})/, '$1-')}`] as [string, string]] : []),
    ['E-mail', payment.customer_email ?? '—'],
    ['CPF ou CNPJ', maskDocument(payment.customer_document)],
    ['Criada em', formatDateTime(payment.created_at)],
    ...(payment.paid_at ? [['Paga em', formatDateTime(payment.paid_at)] as [string, string]] : []),
    ...(status === 'pending' || status === 'expired' ? [[status === 'pending' ? 'Expira em' : 'Expirou em', formatDateTime(payment.expires_at)] as [string, string]] : []),
    ...(payment.refunded_at ? [['Reembolsada em', formatDateTime(payment.refunded_at)] as [string, string]] : []),
    ...(route ? [['Rota do Pix', route] as [string, string]] : []),
    ['ID da cobrança', <code key="i">{payment.id}</code>],
    ['ID do Pix', <code key="x">{payment.pix_txid}</code>],
  ];

  return (
    <>
      <Link className="ed-back" href="/dashboard/cobrancas">← Cobranças</Link>
      <header className="cb-head">
        <div>
          <h1>{payment.customer_name}</h1>
          <p className="cb-total"><Money cents={payment.amount_cents} /> <PaymentBadge status={status} /></p>
        </div>
        <div className="row">
          {canSimulate ? (
            <form action={simulatePaymentAction}>
              <input type="hidden" name="id" value={payment.id} />
              <button type="submit" title="Só existe no ambiente de testes">Simular pagamento</button>
            </form>
          ) : null}
          {status === 'paid' ? <RefundButton id={payment.id} amount={formatBRL(payment.amount_cents)} /> : null}
        </div>
      </header>
      <Flash ok={sp.ok} erro={sp.erro} />

      <div className="cb-detail">
        <section>
          <h2>Detalhes</h2>
          <dl className="cb-facts">
            {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
        </section>

        <div>
          {qr ? (
            <section>
              <div className="spread"><h2>Pix para o cliente pagar</h2><StatusPoller active /></div>
              <div className="cb-pix">
                <div className="qr" dangerouslySetInnerHTML={{ __html: qr }} role="img" aria-label="QR Code Pix" />
                <div>
                  <p className="small muted">O cliente escaneia o QR Code ou cola o código no app do banco.</p>
                  <div className="code">{payment.pix_code}</div>
                  <div className="row">
                    <CopyButton text={payment.pix_code} label="Copiar código Pix" className="btn btn-primary btn-sm" />
                    <Link className="btn btn-sm" href={`/pay/${payment.id}`} target="_blank">Abrir página de pagamento</Link>
                  </div>
                </div>
              </div>
            </section>
          ) : null}
          {delivery.canResend ? <DeliveryPanel payment={payment} state={delivery} /> : null}
          <section>
            <h2>Linha do tempo</h2>
            {timeline.length === 0 ? (
              <p className="small muted">Sem eventos registrados.</p>
            ) : (
              <ol className="timeline">
                {timeline.map((t, i) => (
                  <li key={`${t.source}-${t.at}-${i}`} className={`tl-item tl-${t.tone}`}>
                    <div className="tl-dot" aria-hidden="true" />
                    <div className="tl-body">
                      <div className="spread">
                        <strong>{t.title}</strong>
                        <span className="small muted">{formatDateTime(t.at)}</span>
                      </div>
                      {t.detail ? <div className="small muted" style={{ wordBreak: 'break-word' }}>{t.detail}</div> : null}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
