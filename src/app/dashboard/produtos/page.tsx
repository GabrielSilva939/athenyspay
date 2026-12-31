import Form from 'next/form';
import Link from 'next/link';
import { requireMerchant } from '@/lib/auth';
import { db } from '@/lib/db';
import { isSoldOut, type ProductRow } from '@/lib/domain/products';
import { Flash, Money, PageHead } from '@/components/ui';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Produtos' };

type Row = ProductRow & { internal_name: string | null; delivery: string | null; sales: number };

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string; q?: string; status?: string; ordem?: string }> }) {
  const { merchant } = await requireMerchant();
  const sp = await searchParams;
  const status = sp.status === 'pausado' ? 'pausado' : sp.status === 'todos' ? 'todos' : 'ativo';
  const ordem = sp.ordem === 'recentes' ? 'recentes' : sp.ordem === 'preco' ? 'preco' : 'vendidos';
  const q = (sp.q ?? '').trim().slice(0, 60);

  const order = ordem === 'recentes' ? 'p.created_at DESC' : ordem === 'preco' ? 'p.price_cents DESC' : 'sales DESC, p.created_at DESC';
  const [rows, toShip] = await Promise.all([
    db().all<Row>(
      `SELECT p.*, s.internal_name, s.delivery,
              (SELECT COUNT(*) FROM payments pay WHERE pay.status = 'paid' AND (pay.payment_link_id = p.link_id
                OR pay.payment_link_id IN (SELECT link_id FROM product_offers WHERE product_id = p.id))) AS sales
         FROM products p LEFT JOIN product_settings s ON s.product_id = p.id
        WHERE p.merchant_id = ?
          ${status === 'ativo' ? 'AND p.active = 1' : status === 'pausado' ? 'AND p.active = 0' : ''}
          ${q ? "AND (p.name LIKE ? OR IFNULL(s.internal_name, '') LIKE ?)" : ''}
        ORDER BY ${order}`,
      q ? [merchant.id, `%${q}%`, `%${q}%`] : [merchant.id],
    ),
    db().first<{ n: number }>(
      `SELECT COUNT(*) AS n FROM order_shipping s JOIN payments p ON p.id = s.payment_id WHERE s.merchant_id = ? AND s.status = 'pending' AND p.status = 'paid'`,
      [merchant.id],
    ),
  ]);

  return (
    <>
      <PageHead
        title="Produtos"
        description="Cada produto tem checkout próprio, ofertas, order bump e upsell."
        actions={
          <div className="row">
            <Link className="btn" href="/dashboard/produtos/pedidos">Pedidos para enviar{toShip?.n ? <span className="badge badge-warn" style={{ marginLeft: 6 }}>{toShip.n}</span> : null}</Link>
            <Link className="btn btn-primary" href="/dashboard/produtos/novo">Adicionar produto</Link>
          </div>
        }
      />
      <Flash ok={sp.ok} erro={sp.erro} />

      <Form key={`${q}|${ordem}|${status}`} className="pl-filters" action="/dashboard/produtos">
        <input name="q" defaultValue={q} placeholder="Pesquisar" aria-label="Pesquisar produtos" />
        <label>Ordenar por
          <select name="ordem" defaultValue={ordem}>
            <option value="vendidos">Mais vendidos</option>
            <option value="recentes">Mais recentes</option>
            <option value="preco">Maior preço</option>
          </select>
        </label>
        <label>Status
          <select name="status" defaultValue={status}>
            <option value="ativo">Ativo</option>
            <option value="pausado">Pausado</option>
            <option value="todos">Todos</option>
          </select>
        </label>
        <button className="btn" type="submit">Filtrar</button>
      </Form>

      {rows.length === 0 ? (
        <div className="pl-empty">
          <strong>{q || status !== 'ativo' ? 'Nenhum produto encontrado.' : 'Você ainda não tem produtos.'}</strong>
          <p className="small muted">Cadastre em 3 passos e o checkout já fica no ar.</p>
          <Link className="btn btn-primary" href="/dashboard/produtos/novo">Adicionar produto</Link>
        </div>
      ) : (
        <div className="pl-grid">
          {rows.map((p) => (
            <article className="pl-card" key={p.id}>
              <Link href={`/dashboard/produtos/${p.id}`} className="pl-img" aria-label={`Abrir ${p.name}`}>
                {p.image_url ? <img src={p.image_url} alt="" /> : <span className="pl-noimg">Sem imagem</span>}
                <span className="pl-cur">BRL</span>
              </Link>
              <div className="pl-body">
                <div className="spread">
                  <strong className="pl-name" title={p.internal_name || p.name}>{p.internal_name || p.name}</strong>
                  <span className={`badge ${p.active ? 'badge-success' : ''}`}>{p.active ? 'Ativo' : 'Pausado'}</span>
                </div>
                <p className="pl-desc">{p.description || 'Sem descrição'}</p>
                <div className="row" style={{ gap: 6 }}>
                  <span className="badge badge-orange">Pagamento único</span>
                  <span className="badge">{p.kind === 'physical' ? 'Físico' : 'Digital'}</span>
                  {isSoldOut(p) ? <span className="badge badge-danger">Esgotado</span> : null}
                </div>
                <div className="pl-price"><Money cents={p.price_cents} /></div>
                <div className="small muted">{p.sales} {p.sales === 1 ? 'venda' : 'vendas'}</div>
                <Link className="btn btn-primary btn-block" href={`/dashboard/produtos/${p.id}`}>Editar produto</Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </>
  );
}
