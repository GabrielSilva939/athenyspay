import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireMerchant } from '@/lib/auth';
import { db } from '@/lib/db';
import { getCheckoutExtras, getCheckoutSettings } from '@/lib/domain/checkout';
import { listOrderBumps } from '@/lib/domain/growth';
import { getProductByLink, PRODUCT_KIND_LABELS } from '@/lib/domain/products';
import { addBumpEditorAction, removeBumpEditorAction, saveCheckoutEditorAction } from '../../produtos/actions';
import { CopyButton } from '@/components/client-ui';
import { Flash, Money, PageHead } from '@/components/ui';
import { appUrl } from '@/lib/util';
import type { PaymentLinkRow } from '@/lib/types';
import { canOperate } from '@/lib/domain/users';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Editar checkout' };

export default async function CheckoutEditorPage({
  params,
  searchParams,
}: {
  params: Promise<{ linkId: string }>;
  searchParams: Promise<{ ok?: string; erro?: string }>;
}) {
  const { merchant } = await requireMerchant();
  const { linkId } = await params;
  const sp = await searchParams;
  const link = await db().first<PaymentLinkRow>('SELECT * FROM payment_links WHERE id = ? AND merchant_id = ?', [linkId, merchant.id]);
  if (!link) notFound();
  const [custom, extras, bumps, product] = await Promise.all([
    getCheckoutSettings(link.id),
    getCheckoutExtras(link.id),
    listOrderBumps(link.id),
    getProductByLink(link.id),
  ]);
  const url = `${appUrl()}/l/${link.id}`;
  const approved = canOperate(merchant);
  const t = [0, 1, 2].map((i) => extras.testimonials[i] ?? { name: '', text: '' });

  return (
    <>
      <PageHead
        title={`Checkout · ${link.name}`}
        description={product ? `Produto ${PRODUCT_KIND_LABELS[product.kind].toLowerCase()} · ${(link.amount_cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}` : 'Link de pagamento'}
        actions={
          <div className="row">
            <Link className="btn btn-primary" href={`/dashboard/checkout/${link.id}/construtor`}>Personalizar (arrastar componentes)</Link>
            <a className="btn" href={`/l/${link.id}`} target="_blank" rel="noreferrer">Ver checkout</a>
            <CopyButton text={url} label="Copiar link" className="btn" />
          </div>
        }
      />
      <Flash ok={sp.ok} erro={sp.erro} />
      <p className="small muted">
        <Link href={product ? `/dashboard/produtos/${product.id}/checkout` : '/dashboard/links'}>← Voltar para {product ? product.name : 'Links de pagamento'}</Link>
      </p>

      <form action={saveCheckoutEditorAction}>
        <input type="hidden" name="linkId" value={link.id} />
        <div className="grid grid-2">
          <div className="card">
            <h2>Aparência e textos</h2>
            <label>Título no checkout<input name="headline" maxLength={80} defaultValue={custom?.headline ?? ''} placeholder={link.name} /></label>
            <label>Mensagem de apoio<input name="message" maxLength={240} defaultValue={custom?.message ?? ''} placeholder="Acesso liberado logo após o pagamento." /></label>
            <label>Mensagem após o pagamento<input name="successMessage" maxLength={240} defaultValue={custom?.success_message ?? ''} placeholder="Obrigado! Verifique seu e-mail." /></label>
            <label>Banner no topo (link https de imagem, opcional)<input name="bannerUrl" type="url" maxLength={500} defaultValue={extras.banner_url ?? ''} placeholder="https://…/banner.jpg" /></label>
            <label>Cor de destaque (vazio = cor da marca)
              <input name="accentColor" pattern="#[0-9a-fA-F]{6}" placeholder="#D9A84E" defaultValue={custom?.accent_color ?? ''} />
            </label>
          </div>

          <div className="card">
            <h2>Conversão</h2>
            <div className="form-row">
              <label>Contador de oferta (minutos, 0 = desligado)<input name="timerMinutes" inputMode="numeric" defaultValue={extras.timer_minutes || ''} placeholder="15" /></label>
              <label>Texto do contador<input name="timerText" maxLength={80} defaultValue={extras.timer_text ?? ''} placeholder="Oferta por tempo limitado" /></label>
            </div>
            <label>Selo de garantia (dias, 0 = sem selo)<input name="guaranteeDays" inputMode="numeric" defaultValue={extras.guarantee_days || ''} placeholder="7" /></label>
            <label className="check"><input type="checkbox" name="showSalesCount" defaultChecked={extras.show_sales_count} /> Mostrar quantas pessoas compraram nas últimas 24 horas (número real)</label>
            <label className="check"><input type="checkbox" name="requirePhone" defaultChecked={extras.require_phone} /> Pedir celular obrigatório</label>
            <label className="check"><input type="checkbox" name="requireDocument" defaultChecked={extras.require_document} /> Pedir CPF obrigatório</label>
          </div>
        </div>

        <div className="card">
          <h2>Depoimentos (até 3)</h2>
          <p className="small muted">Use depoimentos reais de clientes. Aparecem ao lado do resumo do pedido.</p>
          {t.map((x, i) => (
            <div className="form-row" key={i}>
              <label>Nome<input name={`t${i}_name`} maxLength={40} defaultValue={x.name} placeholder="Ana S." /></label>
              <label>Depoimento<input name={`t${i}_text`} maxLength={240} defaultValue={x.text} placeholder="Comprei e recebi na hora." /></label>
            </div>
          ))}
          <button className="btn-primary" type="submit" disabled={!approved}>Salvar checkout</button>
        </div>
      </form>

      <div className="card">
        <h2>Order bumps (ofertas no checkout)</h2>
        <p className="small muted">O comprador marca com um clique e o valor entra no mesmo Pix.</p>
        {bumps.map((b) => (
          <div className="list-item" key={b.id}>
            <div style={{ minWidth: 0 }}>
              <strong>{b.title}</strong> <span className="small muted">+<Money cents={b.amount_cents} /></span>
              {b.description ? <div className="small muted">{b.description}</div> : null}
            </div>
            <form action={removeBumpEditorAction}>
              <input type="hidden" name="linkId" value={link.id} />
              <input type="hidden" name="id" value={b.id} />
              <button className="btn-sm btn-danger" type="submit">Remover</button>
            </form>
          </div>
        ))}
        <form action={addBumpEditorAction} style={{ marginTop: 12 }}>
          <input type="hidden" name="linkId" value={link.id} />
          <div className="form-row">
            <label>Título da oferta<input name="title" required minLength={2} maxLength={80} placeholder="Garantia estendida" /></label>
            <label>Valor adicional (R$)<input name="amount" required inputMode="decimal" placeholder="19,90" /></label>
          </div>
          <label>Descrição (opcional)<input name="description" maxLength={240} /></label>
          <button className="btn-sm" type="submit" disabled={!approved}>Adicionar oferta</button>
        </form>
      </div>
    </>
  );
}
