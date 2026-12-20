import { Flash } from '@/components/ui';
import { savePaymentAction } from '../../shell-actions';
import { loadProduct } from '../load';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Pagamento' };

const cents = (v: number) => (v / 100).toFixed(2).replace('.', ',');

export default async function PaymentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { product, base } = await loadProduct(id);
  return (
    <>
      <div className="small muted">Configuração</div>
      <h2 className="pd-h">Pagamento</h2>
      <Flash ok={sp.ok} erro={sp.erro} />
      <form action={savePaymentAction}>
        <input type="hidden" name="productId" value={product.id} />
        <input type="hidden" name="back" value={`${base}/pagamento`} />
        <div className="card">
          <h3>Como você vai cobrar?</h3>
          <div className="choice-grid">
            <label className="choice on"><input type="radio" name="model" value="single" defaultChecked /><strong>Pagamento único</strong><small>Cobra uma vez, à vista no Pix</small></label>
            <div className="choice off" aria-disabled="true"><strong>Assinatura</strong><small>Em breve</small></div>
          </div>
          <div className="form-row" style={{ marginTop: 16 }}>
            <label>Valor à vista (R$)<input name="price" required inputMode="decimal" defaultValue={cents(product.price_cents)} /></label>
            <label>Período de acesso<select name="access" defaultValue="vitalicio"><option value="vitalicio">Vitalício</option></select></label>
          </div>
          <p className="small muted">Este é o preço da oferta original. Para vender o mesmo produto por outro valor, crie uma oferta em Ofertas.</p>
        </div>
        <div className="card">
          <h3>Métodos de pagamento</h3>
          <p className="small muted">O primeiro da lista já vem selecionado para o comprador.</p>
          <ul className="method-list">
            <li className="on"><span className="m-ord">1</span><div><strong>Pix</strong><small>Padrão · já vem selecionado no checkout</small></div><span className="badge badge-success">Ligado</span></li>
            <li><span className="m-ord">2</span><div><strong>Cartão de crédito</strong><small>Parcelado em até 12x</small></div><span className="badge">Em breve</span></li>
            <li><span className="m-ord">3</span><div><strong>Boleto</strong><small>Compensação em até 2 dias úteis</small></div><span className="badge">Em breve</span></li>
          </ul>
          <h3 style={{ marginTop: 18 }}>Internacional</h3>
          <p className="small muted">Desligado: o produto não vende fora do Brasil.</p>
        </div>
        <button className="btn-primary" type="submit">Salvar</button>
      </form>
    </>
  );
}
