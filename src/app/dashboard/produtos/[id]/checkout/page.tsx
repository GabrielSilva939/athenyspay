import Link from 'next/link';
import { listOffers, offerLabel } from '@/lib/domain/product-shell';
import { Money } from '@/components/ui';
import { loadProduct } from '../load';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Personalizar checkout' };

export default async function CheckoutsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { product, base } = await loadProduct(id);
  const offers = await listOffers(product);
  return (
    <>
      <h2 className="pd-h">Personalizar checkout</h2>
      <p className="small muted">Cada oferta tem o próprio checkout. Em Personalizar você monta a página arrastando componentes (texto, imagem, selo, depoimento, cronômetro e mais), escolhe as cores e o modelo do order bump. Em Configurações ficam textos, banner, campos e order bumps.</p>
      <div className="card">
        <table className="pd-table">
          <thead><tr><th>Nome</th><th>Preço</th><th>Oferta</th><th>Vendas</th><th /></tr></thead>
          <tbody>
            {offers.map((o) => (
              <tr key={o.id}>
                <td>{o.original ? <>Checkout principal <span className="badge badge-success">Padrão</span></> : `Checkout ${offerLabel(o)}`}</td>
                <td><Money cents={o.amount_cents} /></td>
                <td><span className="badge badge-orange">{offerLabel(o)}</span></td>
                <td data-label="Vendas">{o.paid_count}</td>
                <td>
                  <div className="row" style={{ justifyContent: 'flex-end' }}>
                    <Link className="btn btn-sm btn-primary" href={`/dashboard/checkout/${o.id}/construtor`}>Personalizar</Link>
                    <Link className="btn btn-sm" href={`/dashboard/checkout/${o.id}?produto=${product.id}`}>Configurações</Link>
                    <a className="btn btn-sm" href={`/l/${o.id}`} target="_blank" rel="noreferrer">Ver</a>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="ow-hint muted">Seu site já pede nome, CPF ou endereço? <Link href={`${base}/loja`}>Use os dados da loja própria</Link> e o checkout não pergunta de novo.</p>
    </>
  );
}
