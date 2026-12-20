import Link from 'next/link';
import { requireMerchant } from '@/lib/auth';
import { listPaidShippingOrders, listProducts, PRODUCT_KIND_LABELS, isSoldOut } from '@/lib/domain/products';
import { createProductAction, markShippedAction, toggleProductAction, updateProductAction } from './actions';
import { ProductForm } from '@/components/product-form';
import { CopyButton } from '@/components/client-ui';
import { Empty, Flash, Money, PageHead } from '@/components/ui';
import { appUrl, formatDateTime } from '@/lib/util';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Produtos' };

const cents = (v: number) => (v / 100).toFixed(2).replace('.', ',');

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const { merchant } = await requireMerchant();
  const sp = await searchParams;
  const [products, orders] = await Promise.all([listProducts(merchant.id), listPaidShippingOrders(merchant.id)]);
  const base = appUrl();
  const approved = merchant.status === 'approved';
  const toShip = orders.filter((o) => o.status === 'pending');

  return (
    <>
      <PageHead
        title="Produtos"
        description="Cadastre produtos físicos ou digitais. Cada produto ganha um checkout próprio, pronto para divulgar."
      />
      <Flash ok={sp.ok} erro={sp.erro} />

      <div className="grid grid-2">
        <div className="card">
          <h2>Novo produto</h2>
          <ProductForm action={createProductAction} submitLabel="Criar produto e checkout" disabled={!approved} />
          {!approved ? <p className="small" style={{ marginTop: 10 }}>Disponível após a aprovação do cadastro.</p> : null}
        </div>

        <div className="card">
          <h2>Seus produtos</h2>
          {products.length === 0 ? (
            <Empty>Nenhum produto ainda. Crie o primeiro ao lado.</Empty>
          ) : (
            products.map((p) => {
              const url = `${base}/l/${p.link_id}`;
              return (
                <div className="list-item product-item" key={p.id}>
                  {p.image_url ? <img src={p.image_url} alt="" className="product-thumb" /> : <div className="product-thumb product-thumb-empty" aria-hidden="true">{p.name.slice(0, 1).toUpperCase()}</div>}
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <strong>{p.name}</strong>{' '}
                    <span className="badge">{PRODUCT_KIND_LABELS[p.kind]}</span>{' '}
                    {!p.active ? <span className="badge">Pausado</span> : null}
                    {isSoldOut(p) ? <span className="badge badge-danger">Esgotado</span> : null}
                    <div className="small muted">
                      <Money cents={p.price_cents} />
                      {p.kind === 'physical' ? <> · frete {p.shipping_cents ? <Money cents={p.shipping_cents} /> : 'grátis'} · estoque {p.stock ?? 'ilimitado'}</> : null}
                      {p.kind === 'digital' && !p.access_url ? <> · <span style={{ color: 'var(--warn)' }}>sem link de acesso</span></> : null}
                    </div>
                    <div className="row" style={{ marginTop: 8 }}>
                      <Link className="btn btn-sm btn-primary" href={`/dashboard/checkout/${p.link_id}`}>Editar checkout</Link>
                      <CopyButton text={url} label="Copiar link do checkout" />
                      <a className="btn btn-sm" href={`/l/${p.link_id}`} target="_blank" rel="noreferrer">Ver checkout</a>
                      <form action={toggleProductAction}>
                        <input type="hidden" name="id" value={p.id} />
                        <input type="hidden" name="active" value={p.active ? '1' : '0'} />
                        <button className="btn-sm" type="submit">{p.active ? 'Pausar vendas' : 'Retomar vendas'}</button>
                      </form>
                    </div>
                    <details className="bump-details">
                      <summary>Editar produto</summary>
                      <div style={{ marginTop: 10 }}>
                        <ProductForm
                          action={updateProductAction}
                          submitLabel="Salvar produto"
                          defaults={{
                            id: p.id,
                            kind: p.kind,
                            name: p.name,
                            description: p.description,
                            price: cents(p.price_cents),
                            imageUrl: p.image_url,
                            accessUrl: p.access_url,
                            accessNote: p.access_note,
                            sku: p.sku,
                            stock: p.stock,
                            shipping: p.shipping_cents ? cents(p.shipping_cents) : '',
                            weight: p.weight_grams,
                          }}
                        />
                      </div>
                    </details>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="card">
        <h2>Pedidos para enviar {toShip.length ? <span className="badge badge-warn">{toShip.length}</span> : null}</h2>
        <p className="small muted">Vendas pagas de produtos físicos. Informe o rastreio ao despachar: o comprador vê na página do pedido.</p>
        {orders.length === 0 ? (
          <Empty>Nenhum pedido físico pago ainda.</Empty>
        ) : (
          orders.map((o) => (
            <div className="list-item" key={o.payment_id} style={{ alignItems: 'flex-start' }}>
              <div style={{ minWidth: 0 }}>
                <strong>{o.product_name}</strong> · <Money cents={o.amount_cents} />{' '}
                <span className={`badge ${o.status === 'pending' ? 'badge-warn' : 'badge-success'}`}>{o.status === 'pending' ? 'A enviar' : 'Enviado'}</span>
                <div className="small muted">
                  {o.customer_name}{o.customer_email ? ` · ${o.customer_email}` : ''}{o.phone ? ` · ${o.phone}` : ''} · pago em {formatDateTime(o.paid_at)}
                </div>
                <div className="small">
                  {o.street}, {o.number}{o.complement ? ` (${o.complement})` : ''} · {o.district} · {o.city}/{o.state} · CEP {o.zip}
                </div>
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
