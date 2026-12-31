import Link from 'next/link';
import { requireMerchant } from '@/lib/auth';
import { db } from '@/lib/db';
import { FormSwitch } from '@/components/link-switch';
import { CopyButton } from '@/components/client-ui';
import { ProductNav } from '@/components/produto/product-nav';
import { appUrl, formatDateTime } from '@/lib/util';
import { toggleProductStatusAction } from '../shell-actions';
import { loadProduct } from './load';

export const dynamic = 'force-dynamic';

export default async function ProductShellLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { merchant } = await requireMerchant();
  // As contagens saem junto com o produto, e só valem para um produto desta loja.
  const [{ product, settings, base }, counts] = await Promise.all([
    loadProduct(id),
    db().first<{ offers: number; bumps: number }>(
      `SELECT (SELECT COUNT(*) FROM product_offers WHERE product_id = p.id) + 1 AS offers,
              (SELECT COUNT(*) FROM order_bumps WHERE active = 1 AND (link_id = p.link_id OR link_id IN (SELECT link_id FROM product_offers WHERE product_id = p.id))) AS bumps
         FROM products p WHERE p.id = ? AND p.merchant_id = ?`,
      [id, merchant.id],
    ),
  ]);
  const url = `${appUrl()}/l/${product.link_id}`;
  const shortUrl = url.replace(/^https?:\/\//, '');

  return (
    <div className="pd">
      <p className="small" style={{ margin: '0 0 12px' }}><Link href="/dashboard/produtos">← Produtos</Link></p>
      <header className="pd-head">
        <div className="pd-thumb">{product.image_url ? <img src={product.image_url} alt="" /> : <span>{product.name.slice(0, 1).toUpperCase()}</span>}</div>
        <div className="pd-title">
          <h1>{settings.internal_name || product.name}</h1>
          <div className="small muted mono">ID: #{product.id}</div>
          <div className="small muted pd-meta">
            Criado em {formatDateTime(product.created_at)} ·
            <form action={toggleProductStatusAction} className="pd-switch-form">
              <input type="hidden" name="productId" value={product.id} />
              <input type="hidden" name="active" value={product.active ? '1' : '0'} />
              <input type="hidden" name="back" value={base} />
              <FormSwitch active={!!product.active} onLabel="Ativo" offLabel="Pausado" onTitle="Pausar vendas" offTitle="Ativar vendas" />
            </form>
          </div>
        </div>
        <div className="pd-actions">
          <div className="pd-link"><span className="mono">{shortUrl}</span><CopyButton text={url} label="Copiar" className="btn btn-sm btn-quiet" /></div>
          <a className="btn" href={`/l/${product.link_id}`} target="_blank" rel="noreferrer">Ver checkout</a>
        </div>
      </header>
      <div className="pd-body">
        <ProductNav base={base} offers={counts?.offers ?? 1} bumps={counts?.bumps ?? 0} members={settings.delivery === 'members'} physical={product.kind === 'physical'} />
        <div className="pd-main">{children}</div>
      </div>
    </div>
  );
}
