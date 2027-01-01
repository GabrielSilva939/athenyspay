import Link from 'next/link';
import { OwnStore } from '@/components/produto/own-store';
import { getOptions } from '@/lib/domain/physical';
import { listOffers, offerLabel } from '@/lib/domain/product-shell';
import { listStores } from '@/lib/domain/stores';
import { appUrl, formatBRL } from '@/lib/util';
import { loadProduct } from '../load';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Loja própria' };

export default async function OwnStorePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { product, merchant, base } = await loadProduct(id);
  const physical = product.kind === 'physical';
  const [offers, stores, choices] = await Promise.all([listOffers(product), listStores(merchant.id), physical ? getOptions(product.id) : null]);
  return (
    <>
      <h2 className="pd-h">Loja própria</h2>
      <p className="small muted">Venda este produto no seu site. O cliente compra lá e paga aqui.</p>
      {product.active ? null : <p className="alert-error">Este produto está pausado. Ative as vendas no topo da página para o checkout abrir.</p>}
      <OwnStore
        product={{ name: product.name, price: formatBRL(product.price_cents), image: product.image_url, physical, variants: choices?.options.length ? `${base}/variacoes` : null }}
        offers={offers.filter((o) => o.original || o.active).map((o) => ({ id: o.id, label: `${offerLabel(o)} · ${formatBRL(o.amount_cents)}` }))}
        accent={merchant.brand_color && merchant.brand_color !== '#ff7a00' ? merchant.brand_color : '#D9A84E'}
        base={`${appUrl()}/l`}
      />
      <p className="ow-more">Tem carrinho ou vende vários produtos no mesmo site? <Link href="/dashboard/checkout-api">{stores.length ? 'Abra Lojas conectadas' : 'Ligue a loja inteira de uma vez'}</Link></p>
    </>
  );
}
