import Link from 'next/link';
import { requireMerchant } from '@/lib/auth';
import { listPaidShippingOrders } from '@/lib/domain/products';
import { markShippedAction } from '../actions';
import { Empty, Flash, Money, PageHead } from '@/components/ui';
import { formatDateTime } from '@/lib/util';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Pedidos para enviar' };

export default async function ShippingOrdersPage({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const { merchant } = await requireMerchant();
  const sp = await searchParams;
  const orders = await listPaidShippingOrders(merchant.id, 200);
  return (
    <>
      <PageHead title="Pedidos para enviar" description="Vendas pagas de produtos físicos. Informe o rastreio ao despachar: o comprador vê na página do pedido." />
      <p className="small"><Link href="/dashboard/produtos">← Produtos</Link></p>
      <Flash ok={sp.ok} erro={sp.erro} />
      <div className="card">
        {orders.length === 0 ? (
          <Empty>Nenhum pedido físico pago ainda.</Empty>
        ) : (
          orders.map((o) => (
            <div className="list-item" key={o.payment_id} style={{ alignItems: 'flex-start' }}>
              {o.photo ? <img className="product-thumb" src={o.photo} alt="" loading="lazy" /> : null}
              <div style={{ minWidth: 0, flex: 1 }}>
                <strong>{o.quantity && o.quantity > 1 ? `${o.quantity}x ` : ''}{o.product_name}{o.variant ? ` (${o.variant})` : ''}</strong> · <Money cents={o.amount_cents} />{' '}
                <span className={`badge ${o.status === 'pending' ? 'badge-warn' : 'badge-success'}`}>{o.status === 'pending' ? 'A enviar' : 'Enviado'}</span>
                <div className="small muted">
                  {o.customer_name}{o.customer_email ? ` · ${o.customer_email}` : ''}{o.phone ? ` · ${o.phone}` : ''} · pago em {formatDateTime(o.paid_at)}
                </div>
                <div className="small">
                  {o.street}, {o.number}{o.complement ? ` (${o.complement})` : ''} · {o.district} · {o.city}/{o.state} · CEP {o.zip}
                </div>
                {o.shipping_method ? <div className="small muted">Frete: {[o.shipping_method, o.shipping_deadline].filter(Boolean).join(', ')}</div> : null}
                {o.tracking_code ? <div className="small mono">Rastreio: {o.tracking_code}</div> : null}
              </div>
              {o.status === 'pending' ? (
                <form action={markShippedAction} className="row">
                  <input type="hidden" name="paymentId" value={o.payment_id} />
                  <input name="tracking" maxLength={40} placeholder="Código de rastreio" aria-label="Código de rastreio" style={{ width: 170 }} />
                  <button className="btn-sm" type="submit">Marcar enviado</button>
                </form>
              ) : null}
            </div>
          ))
        )}
      </div>
    </>
  );
}
