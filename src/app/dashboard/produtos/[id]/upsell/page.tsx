import { upsellChoices } from '@/lib/domain/product-shell';
import { Flash } from '@/components/ui';
import { saveUpsellAction } from '../../shell-actions';
import { loadProduct } from '../load';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Upsell e página de obrigado' };

export default async function UpsellPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { product, settings, base, merchant } = await loadProduct(id);
  const choices = await upsellChoices(merchant.id, product.id);
  return (
    <>
      <h2 className="pd-h">Upsell e página de obrigado</h2>
      <p className="small muted">Depois que o Pix é confirmado, mostre ao comprador uma segunda oferta ou leve-o para a sua página de obrigado.</p>
      <Flash ok={sp.ok} erro={sp.erro} />
      <form action={saveUpsellAction}>
        <input type="hidden" name="productId" value={product.id} />
        <input type="hidden" name="back" value={`${base}/upsell`} />
        <div className="card">
          <h3>Upsell</h3>
          <p className="small muted">Aparece na tela de pagamento confirmado, com um botão que abre o checkout da oferta escolhida.</p>
          <label>Oferta do upsell
            <select name="upsellLinkId" defaultValue={settings.upsell_link_id ?? ''}>
              <option value="">Sem upsell</option>
              {choices.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </label>
          <label>Chamada<input name="upsellTitle" maxLength={120} defaultValue={settings.upsell_title ?? ''} placeholder="Espere! Leve também a mentoria com 50% de desconto" /></label>
        </div>
        <div className="card">
          <h3>Página de obrigado</h3>
          <p className="small muted">Opcional. O comprador vê um botão para a sua página depois de pagar.</p>
          <label>Link da página<input name="thankyouUrl" type="url" maxLength={500} defaultValue={settings.thankyou_url ?? ''} placeholder="https://seusite.com/obrigado" /></label>
        </div>
        <button className="btn-primary" type="submit">Salvar</button>
      </form>
    </>
  );
}
