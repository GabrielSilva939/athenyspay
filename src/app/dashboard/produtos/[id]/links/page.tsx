import { listOffers, offerLabel } from '@/lib/domain/product-shell';
import { CopyButton } from '@/components/client-ui';
import { Money } from '@/components/ui';
import { appUrl } from '@/lib/util';
import { loadProduct } from '../load';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Links' };

export default async function LinksPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { product } = await loadProduct(id);
  const offers = await listOffers(product);
  const base = appUrl();
  return (
    <>
      <h2 className="pd-h">Links</h2>
      <p className="small muted">Cada oferta tem um link de checkout. Para saber de onde vêm as vendas, acrescente <code>?utm_source=instagram</code> (ou outra origem) ao final do link.</p>
      <div className="card">
        <table className="pd-table">
          <thead><tr><th>Oferta</th><th>Preço</th><th>Vendas</th><th>Link</th></tr></thead>
          <tbody>
            {offers.map((o) => {
              const url = `${base}/l/${o.id}`;
              return (
                <tr key={o.id}>
                  <td>{offerLabel(o)} {o.active ? null : <span className="badge">Pausada</span>}</td>
                  <td><Money cents={o.amount_cents} /></td>
                  <td data-label="Vendas">{o.paid_count}</td>
                  <td><div className="row"><code className="small mono">{url.replace(/^https?:\/\//, '')}</code><CopyButton text={url} label="Copiar" /></div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
