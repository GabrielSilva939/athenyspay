import { CATEGORIES } from '@/lib/domain/product-shell';
import { CountedTextarea, ImagePicker } from '@/components/produto/image-picker';
import { PhotoManager } from '@/components/produto/photo-manager';
import { Flash } from '@/components/ui';
import { listPhotos } from '@/lib/domain/physical';
import { PHYSICAL_LIMITS } from '@/lib/physical';
import { addPhotoAction, orderPhotosAction, removePhotoAction } from '../physical-actions';
import { saveProductInfoAction } from '../../shell-actions';
import { loadProduct } from '../load';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Produto' };

export default async function ProductInfoPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { product, settings, base } = await loadProduct(id);
  const photos = product.kind === 'physical' ? await listPhotos(product) : null;
  return (
    <>
      <div className="small muted">Configuração</div>
      <h2 className="pd-h">Produto</h2>
      <Flash ok={sp.ok} erro={sp.erro} />
      <form action={saveProductInfoAction}>
        <input type="hidden" name="productId" value={product.id} />
        <input type="hidden" name="back" value={`${base}/produto`} />
        <div className="grid grid-2">
          <div className="card">
            <h3>Informações de produto</h3>
            <p className="small muted">O que o comprador vê no checkout.</p>
            <label>Nome do produto<input name="name" required minLength={2} maxLength={100} defaultValue={product.name} /></label>
            <label>
              Nome interno (opcional)
              <input name="internalName" maxLength={100} defaultValue={settings.internal_name ?? ''} />
              <span className="small muted" style={{ display: 'block', marginTop: 4 }}>Só você vê. Aparece na sua lista de produtos no lugar do nome.</span>
            </label>
            <label>Descrição<CountedTextarea name="description" max={100} defaultValue={(product.description ?? '').slice(0, 100)} /></label>
            <label>
              Categoria
              <select name="category" defaultValue={settings.category ?? ''}>
                <option value="">Selecione</option>
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <div className="small muted">Público: Brasil, em real. Definido ao criar o produto.</div>
          </div>
          <div className="card">
            {photos ? (
              <>
                <h3>Fotos do produto</h3>
                <p className="small muted">O comprador passa as fotos no checkout. A capa aparece também na lista de produtos.</p>
                <PhotoManager
                  initial={photos}
                  max={PHYSICAL_LIMITS.photos}
                  add={addPhotoAction.bind(null, product.id)}
                  remove={removePhotoAction.bind(null, product.id)}
                  order={orderPhotosAction.bind(null, product.id)}
                />
              </>
            ) : (
              <>
                <h3>Imagem do produto</h3>
                <p className="small muted">Aparece no checkout e na lista de produtos.</p>
                <ImagePicker current={product.image_url} allowRemove />
              </>
            )}
          </div>
        </div>
        <div className="grid grid-2">
          <div className="card">
            <h3>Garantia</h3>
            <p className="small muted">Prazo, em dias, que o comprador tem para pedir o reembolso. Aparece como selo no checkout.</p>
            <label>
              Garantia
              <select name="guaranteeDays" defaultValue={String(settings.guarantee_days)}>
                <option value="0">Sem garantia</option>
                <option value="7">7 dias</option>
                <option value="14">14 dias</option>
                <option value="21">21 dias</option>
                <option value="30">30 dias</option>
              </select>
            </label>
          </div>
          <div className="card">
            <h3>Vídeo no checkout</h3>
            <p className="small muted">O vídeo aparece no topo do checkout, acima de todo o conteúdo. Cole o link do YouTube, do Vimeo ou de um arquivo .mp4.</p>
            <label>Link do vídeo<input name="videoUrl" type="url" maxLength={500} defaultValue={settings.video_url ?? ''} placeholder="https://youtube.com/watch?v=..." /></label>
          </div>
        </div>
        <button className="btn-primary" type="submit">Salvar</button>
      </form>
    </>
  );
}
