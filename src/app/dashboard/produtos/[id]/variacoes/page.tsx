import Link from 'next/link';
import { OptionsEditor } from '@/components/produto/options-editor';
import { Empty } from '@/components/ui';
import { getOptions, listPhotos } from '@/lib/domain/physical';
import { appUrl } from '@/lib/util';
import { loadProduct } from '../load';
import { saveOptionsAction } from '../physical-actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Variações' };

export default async function VariantsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { product, base } = await loadProduct(id);
  if (product.kind !== 'physical') {
    return (
      <>
        <h2 className="pd-h">Variações</h2>
        <Empty>Só produto físico tem variações. Mude o canal em <Link href={`${base}/entrega`}>Entrega</Link>.</Empty>
      </>
    );
  }
  const [{ options, variants }, photos] = await Promise.all([getOptions(product.id), listPhotos(product)]);
  return (
    <>
      <div className="small muted">Configuração</div>
      <h2 className="pd-h">Variações</h2>
      <p className="small muted">Cor, tamanho ou modelo. O comprador escolhe na sua loja e chega ao checkout com a escolha pronta. Sem variações, deixe vazio.</p>
      <OptionsEditor
        initial={options}
        variants={variants}
        photos={photos.map((p) => p.url)}
        photosHref={`${base}/produto`}
        checkoutUrl={`${appUrl()}/l/${product.link_id}`}
        save={saveOptionsAction.bind(null, product.id)}
      />
    </>
  );
}
