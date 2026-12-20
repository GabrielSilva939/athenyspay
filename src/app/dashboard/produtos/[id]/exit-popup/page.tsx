import Link from 'next/link';
import { listCoupons } from '@/lib/domain/growth';
import { Flash } from '@/components/ui';
import { saveExitPopupAction } from '../../shell-actions';
import { loadProduct } from '../load';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Promoção exit popup' };

export default async function ExitPopupPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { product, settings, base, merchant } = await loadProduct(id);
  const coupons = (await listCoupons(merchant.id)).filter((c) => c.active);
  return (
    <>
      <h2 className="pd-h">Promoção exit popup</h2>
      <p className="small muted">Quando o comprador tenta sair do checkout sem pagar, aparece uma janela oferecendo um cupom. Um clique aplica o desconto.</p>
      <Flash ok={sp.ok} erro={sp.erro} />
      <form action={saveExitPopupAction}>
        <input type="hidden" name="productId" value={product.id} />
        <input type="hidden" name="back" value={`${base}/exit-popup`} />
        <div className="card">
          <label className="toggle-row"><span><strong>Ligar promoção de saída</strong><small>Aparece uma vez por visita.</small></span><input type="checkbox" name="exitEnabled" defaultChecked={settings.exit_enabled} /></label>
          <label>Título da janela<input name="exitTitle" maxLength={120} defaultValue={settings.exit_title ?? ''} placeholder="Espere! Temos um desconto para você" /></label>
          <label>Cupom oferecido
            <select name="exitCoupon" defaultValue={settings.exit_coupon ?? ''}>
              <option value="">Selecione</option>
              {coupons.map((c) => <option key={c.id} value={c.code}>{c.code} · {c.percent_off !== null ? `${c.percent_off}%` : `R$ ${((c.amount_off_cents ?? 0) / 100).toFixed(2).replace('.', ',')}`}</option>)}
            </select>
          </label>
          {coupons.length === 0 ? <p className="small muted">Você ainda não tem cupons ativos. <Link href={`${base}/cupons`}>Criar cupom</Link></p> : null}
        </div>
        <button className="btn-primary" type="submit">Salvar</button>
      </form>
    </>
  );
}
