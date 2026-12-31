import Link from 'next/link';
import { OwnStore } from '@/components/produto/own-store';
import { listOffers, offerLabel } from '@/lib/domain/product-shell';
import { listStores } from '@/lib/domain/stores';
import { appUrl, formatBRL } from '@/lib/util';
import { loadProduct } from '../load';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Loja própria' };

export default async function OwnStorePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { product, merchant, base } = await loadProduct(id);
  const [offers, stores] = await Promise.all([listOffers(product), listStores(merchant.id)]);
  return (
    <>
      <h2 className="pd-h">Loja própria</h2>
      <p className="small muted">Seu site já pede os dados do cliente? O checkout recebe tudo pronto e não pergunta de novo.</p>
      {product.active ? null : <p className="alert-error">Este produto está pausado. Ative as vendas no topo da página para o checkout abrir.</p>}
      <OwnStore
        product={{ name: product.name, price: formatBRL(product.price_cents), image: product.image_url, physical: product.kind === 'physical', variants: product.kind === 'physical' ? `${base}/variacoes` : null }}
        offers={offers.filter((o) => o.original || o.active).map((o) => ({ id: o.id, label: `${offerLabel(o)} · ${formatBRL(o.amount_cents)}` }))}
        accent={merchant.brand_color && merchant.brand_color !== '#ff7a00' ? merchant.brand_color : '#D9A84E'}
        base={`${appUrl()}/l`}
      />
      <div className="ol-more">
        <p className="muted"><b>Seu site tem carrinho ou vários produtos?</b><br />Conecte a loja inteira uma vez só, em Lojas conectadas. Lá o Pix também pode aparecer dentro do seu site.</p>
        <Link className="btn" href="/dashboard/checkout-api">{stores.length ? 'Abrir minhas lojas' : 'Conectar a loja inteira'}</Link>
      </div>
    </>
  );
}
