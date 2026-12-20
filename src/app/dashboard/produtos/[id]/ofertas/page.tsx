import { listOffers, offerLabel } from '@/lib/domain/product-shell';
import { CopyButton } from '@/components/client-ui';
import { Flash, Money } from '@/components/ui';
import { appUrl } from '@/lib/util';
import { createOfferAction, toggleOfferAction } from '../../shell-actions';
import { loadProduct } from '../load';
import { canOperate } from '@/lib/domain/users';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Ofertas' };

export default async function OffersPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { product, base, merchant } = await loadProduct(id);
  const offers = await listOffers(product);
  const url = appUrl();
  return (
    <>
      <h2 className="pd-h">Oferta original</h2>
      <p className="small muted">Esta é a configuração padrão do seu produto.</p>
      <Flash ok={sp.ok} erro={sp.erro} />
      <div className="pd-kpis">
        <div><small>Valor do produto</small><b><Money cents={product.price_cents} /></b></div>
        <div><small>Modelo de pagamento</small><b>Único</b></div>
        <div><small>Período de acesso</small><b>Vitalício</b></div>
      </div>

      <h2 className="pd-h" style={{ marginTop: 26 }}>Ofertas</h2>
      <p className="small muted">Venda o mesmo produto por outro preço, com checkout e link próprios (ex.: oferta de lançamento, preço para lista VIP).</p>
      <div className="card">
        <form action={createOfferAction} className="form-row" style={{ alignItems: 'end' }}>
          <input type="hidden" name="productId" value={product.id} />
          <input type="hidden" name="back" value={`${base}/ofertas`} />
          <label>Nome da oferta<input name="name" required minLength={2} maxLength={100} placeholder="Oferta de lançamento" /></label>
          <label>Valor (R$)<input name="price" required inputMode="decimal" placeholder="97,00" /></label>
          <button className="btn-primary" type="submit" disabled={!canOperate(merchant)} style={{ marginBottom: 14 }}>Adicionar oferta</button>
        </form>
        <table className="pd-table">
          <thead><tr><th>Nome</th><th>Valor</th><th>Status</th><th>Link</th><th /></tr></thead>
          <tbody>
            {offers.map((o) => {
              const link = `${url}/l/${o.id}`;
              return (
                <tr key={o.id}>
                  <td>{offerLabel(o)}</td>
                  <td><Money cents={o.amount_cents} /></td>
                  <td>{(o.original ? product.active : o.active) ? <span className="badge badge-success">Ativo</span> : <span className="badge">Pausado</span>}</td>
                  <td><CopyButton text={link} label="Copiar link" /></td>
                  <td>
                    {o.original ? null : (
                      <form action={toggleOfferAction}>
                        <input type="hidden" name="productId" value={product.id} />
                        <input type="hidden" name="linkId" value={o.id} />
                        <input type="hidden" name="active" value={o.active ? '1' : '0'} />
                        <input type="hidden" name="back" value={`${base}/ofertas`} />
                        <button className="btn-sm" type="submit">{o.active ? 'Pausar' : 'Ativar'}</button>
                      </form>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
