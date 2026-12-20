import Link from 'next/link';
import { db } from '@/lib/db';
import { readiness, DELIVERY_LABELS } from '@/lib/domain/product-shell';
import { CopyButton } from '@/components/client-ui';
import { Flash, Money } from '@/components/ui';
import { appUrl } from '@/lib/util';
import { loadProduct } from './load';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Visão geral do produto' };

export default async function ProductOverview({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { product, settings, base } = await loadProduct(id);
  const url = `${appUrl()}/l/${product.link_id}`;
  const items = readiness(product, settings, base);
  const ready = items.filter((i) => i.ok).length;
  const stats = await db().first<{ paid: number; revenue: number; pending: number }>(
    `SELECT SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS paid,
            SUM(CASE WHEN status = 'paid' THEN amount_cents ELSE 0 END) AS revenue,
            SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending
       FROM payments
      WHERE created_at >= ? AND (payment_link_id = ? OR payment_link_id IN (SELECT link_id FROM product_offers WHERE product_id = ?))`,
    [new Date(Date.now() - 30 * 86_400_000).toISOString(), product.link_id, product.id],
  );
  const tools = [
    { label: 'Order bump', href: `${base}/order-bump` },
    { label: 'Upsell ou página de obrigado', href: `${base}/upsell`, on: !!(settings.upsell_link_id || settings.thankyou_url) },
    { label: 'Promoção exit popup', href: `${base}/exit-popup`, on: settings.exit_enabled },
    { label: 'Vídeo no checkout', href: `${base}/produto`, on: !!settings.video_url },
    { label: 'Garantia', href: `${base}/produto`, on: settings.guarantee_days > 0 },
  ];

  return (
    <>
      <h2 className="pd-h">Visão geral</h2>
      <Flash ok={sp.ok} erro={sp.erro} />

      <div className="pd-linkbar">
        <span className="small muted">Link principal</span>
        <code className="mono">{url}</code>
        <CopyButton text={url} label="Copiar" className="btn btn-primary btn-sm" />
        <Link className="small" href={`${base}/links`}>Ver links</Link>
      </div>

      <div className="pd-kpis">
        <div><small>Vendas (30 dias)</small><b>{stats?.paid ?? 0}</b></div>
        <div><small>Faturamento (30 dias)</small><b><Money cents={stats?.revenue ?? 0} /></b></div>
        <div><small>Pix aguardando</small><b>{stats?.pending ?? 0}</b></div>
      </div>

      <div className="grid grid-2">
        <div className="card">
          <div className="spread"><h3>Preço e pagamento</h3><Link className="btn btn-sm" href={`${base}/pagamento`}>Editar valores e métodos</Link></div>
          <div className="pd-price-row">
            <div><span className="small muted">Brasil</span> <span className="badge badge-success">Vende</span><b><Money cents={product.price_cents} /></b></div>
            <div><span className="small muted">Internacional</span> <span className="badge">Em breve</span><b>—</b></div>
          </div>
          <p className="small muted" style={{ marginTop: 10 }}>Entrega: {DELIVERY_LABELS[settings.delivery].title}</p>
        </div>
        <div className="card">
          <div className="spread"><h3>O que falta</h3><span className="small muted">{ready} de {items.length} prontos</span></div>
          <div className="pd-progress"><i style={{ width: `${(ready / items.length) * 100}%` }} /></div>
          {items.map((i) => (
            <div className="pd-check" key={i.key}>
              <span className={i.ok ? 'ok' : ''} aria-hidden="true">{i.ok ? '✓' : '○'}</span>
              <div><strong>{i.label}</strong><small>{i.detail}</small></div>
              <Link href={i.href} className="small">Editar</Link>
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <h3>Vender mais</h3>
        <div className="pd-tools">
          {tools.map((t) => (
            <Link key={t.label} href={t.href} className={`pd-tool${t.on ? ' on' : ''}`}>
              <span>{t.label}</span>
              <small>{t.on ? 'Em uso' : 'Criar'}</small>
            </Link>
          ))}
        </div>
      </div>
    </>
  );
}
