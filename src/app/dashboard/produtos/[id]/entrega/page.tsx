import { DeliveryFields } from '@/components/produto/delivery-fields';
import { Flash } from '@/components/ui';
import { getShippingSetup } from '@/lib/domain/physical';
import { saveDeliveryAction } from '../../shell-actions';
import { loadProduct } from '../load';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Entrega' };

export default async function DeliveryPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { product, settings: s, base, user } = await loadProduct(id);
  const shipping = await getShippingSetup(product);
  const wa = s.support_whatsapp?.replace(/^55/, '') ?? '';
  return (
    <>
      <div className="small muted">Configuração</div>
      <h2 className="pd-h">Entrega</h2>
      <Flash ok={sp.ok} erro={sp.erro} />
      <form action={saveDeliveryAction}>
        <input type="hidden" name="productId" value={product.id} />
        <input type="hidden" name="back" value={`${base}/entrega`} />
        <input type="hidden" name="was" value={s.delivery} />
        <div className="card">
          <h3>Canal de entrega</h3>
          <DeliveryFields
            delivery={s.delivery}
            accessUrl={product.access_url ?? ''}
            accessNote={product.access_note ?? ''}
            shipping={shipping}
            stock={product.stock === null ? '' : String(product.stock)}
            sku={product.sku ?? ''}
            weight={product.weight_grams === null ? '' : String(product.weight_grams)}
          />
        </div>
        <div className="card">
          <h3>Checkout</h3>
          <label className="toggle-row"><span><strong>Confirmar e-mail</strong><small>O comprador digita o e-mail duas vezes no checkout.</small></span><input type="checkbox" name="confirmEmail" defaultChecked={s.confirm_email} /></label>
          <label className="toggle-row"><span><strong>Campo de cupom</strong><small>O comprador pode informar um cupom de desconto.</small></span><input type="checkbox" name="couponField" defaultChecked={s.coupon_field} /></label>
          <label className="toggle-row"><span><strong>Solicitar endereço do comprador</strong><small>Sempre ligado em produto físico.</small></span><input type="checkbox" name="requestAddress" defaultChecked={s.request_address} /></label>
        </div>
        <div className="card">
          <h3>Página e suporte</h3>
          <div className="form-row">
            <label>E-mail de suporte<input name="supportEmail" type="email" defaultValue={s.support_email ?? user.email} /></label>
            <label>Nome de exibição do produtor<input name="producerName" maxLength={60} defaultValue={s.producer_name ?? ''} /></label>
          </div>
          <div className="form-row">
            <label>Página de vendas (opcional)<input name="salesPageUrl" type="url" maxLength={500} defaultValue={s.sales_page_url ?? ''} placeholder="https://seusite.com" /></label>
            <label>WhatsApp de suporte (opcional)<input name="supportWhatsapp" inputMode="tel" defaultValue={wa} placeholder="(11) 90000-0000" /></label>
          </div>
        </div>
        <button className="btn-primary" type="submit">Salvar</button>
      </form>
    </>
  );
}
