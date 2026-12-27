import { SubmitButton } from '@/components/client-ui';
import { ImagePicker } from '@/components/produto/image-picker';
import { Flash } from '@/components/ui';
import { getArea } from '@/lib/domain/area';
import { loadProduct } from '../../load';
import { saveAppearanceAction } from '../actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Aparência da área de membros' };

export default async function AreaAppearance({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { product } = await loadProduct(id);
  const area = await getArea(product.id);
  return (
    <>
      <Flash ok={sp.ok} erro={sp.erro} />
      <form action={saveAppearanceAction} className="ma-look">
        <input type="hidden" name="productId" value={product.id} />
        <label>Título<input name="title" maxLength={100} defaultValue={area?.title ?? ''} placeholder={product.name} /></label>
        <label>Texto de boas-vindas (opcional)<textarea name="description" rows={3} maxLength={400} defaultValue={area?.description ?? ''} placeholder={product.description ?? 'O que o aluno vai encontrar aqui'} /></label>
        <label>Cor dos botões<input name="accent" type="color" defaultValue={area?.accent_color ?? '#D9A84E'} /></label>
        <div><div className="small muted" style={{ marginBottom: 6 }}>Banner do topo (opcional)</div><ImagePicker current={area?.banner_url} allowRemove alt="Banner da área de membros" hint="deitada, 16 por 9" ratio="16 / 9" max={1600} /></div>
        <SubmitButton pendingLabel="Salvando…">Salvar aparência</SubmitButton>
      </form>
    </>
  );
}
