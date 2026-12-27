import { listOrderBumps } from '@/lib/domain/growth';
import { listOffers, offerLabel } from '@/lib/domain/product-shell';
import { ImagePicker } from '@/components/produto/image-picker';
import { Empty, Flash, Money } from '@/components/ui';
import { addBumpAction, removeBumpAction } from '../../shell-actions';
import { loadProduct } from '../load';
import { canOperate } from '@/lib/domain/users';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Order bump' };

export default async function OrderBumpPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { product, base, merchant } = await loadProduct(id);
  const offers = await listOffers(product);
  const bumps = (await Promise.all(offers.map(async (o) => (await listOrderBumps(o.id)).map((b) => ({ ...b, offer: offerLabel(o) }))))).flat();
  return (
    <>
      <h2 className="pd-h">Order bump</h2>
      <p className="small muted">Oferta extra que o comprador marca com um clique no checkout. O valor entra no mesmo Pix.</p>
      <Flash ok={sp.ok} erro={sp.erro} />
      <div className="card">
        <h3>Novo order bump</h3>
        <form action={addBumpAction}>
          <input type="hidden" name="productId" value={product.id} />
          <input type="hidden" name="back" value={`${base}/order-bump`} />
          <div className="form-row">
            <label>Aparece no checkout da oferta
              <select name="linkId" defaultValue={product.link_id}>
                {offers.map((o) => <option key={o.id} value={o.id}>{offerLabel(o)} · R$ {(o.amount_cents / 100).toFixed(2).replace('.', ',')}</option>)}
              </select>
            </label>
            <label>Valor adicional (R$)<input name="amount" required inputMode="decimal" placeholder="19,90" /></label>
          </div>
          <label>Chamada (título)<input name="title" required minLength={2} maxLength={80} placeholder="Planilha de precificação" /></label>
          <label>Descrição (opcional)<input name="description" maxLength={240} placeholder="Leve também a planilha pronta por um valor especial." /></label>
          <div className="bump-pic"><span className="small muted">Foto (opcional)</span><ImagePicker alt="Foto da oferta" max={600} /></div>
          <button className="btn-primary" type="submit" disabled={!canOperate(merchant)}>Adicionar order bump</button>
        </form>
      </div>
      <div className="card">
        <h3>Order bumps ativos</h3>
        {bumps.length === 0 ? <Empty>Nenhum order bump ainda.</Empty> : bumps.map((b) => (
          <div className="list-item" key={b.id}>
            {b.photo ? <img className="product-thumb" src={b.photo} alt="" /> : null}
            <div style={{ minWidth: 0, flex: 1 }}>
              <strong>{b.title}</strong> <span className="small muted">+<Money cents={b.amount_cents} /> · {b.offer}</span>
              {b.description ? <div className="small muted">{b.description}</div> : null}
            </div>
            <form action={removeBumpAction}>
              <input type="hidden" name="productId" value={product.id} />
              <input type="hidden" name="bumpId" value={b.id} />
              <input type="hidden" name="back" value={`${base}/order-bump`} />
              <button className="btn-sm btn-danger" type="submit">Remover</button>
            </form>
          </div>
        ))}
      </div>
    </>
  );
}
