import Form from 'next/form';
import Link from 'next/link';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { HUB } from '@/lib/domain/hub';
import { platformPixRoutes } from '@/lib/domain/pix-route';
import { Seg } from '@/components/seg';
import { Empty, Flash, PageHead, PAYMENT_LABELS, PaymentBadge } from '@/components/ui';
import { formatBRL, formatDateTime } from '@/lib/util';
import type { PaymentRow, PaymentStatus } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function AdminTransactions({ searchParams }: { searchParams: Promise<{ status?: string; q?: string; ok?: string; erro?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const statuses = ['pending', 'paid', 'expired', 'refunded'];
  const status = statuses.includes(sp.status ?? '') ? (sp.status as string) : '';
  const q = (sp.q ?? '').trim().slice(0, 80);
  const term = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  const [rows, platform, totals] = await Promise.all([
    db().all<PaymentRow & { brand_name: string; provider: string | null }>(
      `SELECT p.*, m.brand_name, r.provider FROM payments p JOIN merchants m ON m.id = p.merchant_id LEFT JOIN payment_provider_refs r ON r.payment_id = p.id
        WHERE (? = '' OR p.status = ?) AND (? = '' OR p.id = ? OR LOWER(m.brand_name) LIKE LOWER(?) ESCAPE '\\' OR LOWER(p.customer_name) LIKE LOWER(?) ESCAPE '\\' OR LOWER(COALESCE(p.customer_email, '')) LIKE LOWER(?) ESCAPE '\\')
        ORDER BY p.created_at DESC LIMIT 200`,
      [status, status, q, q, term, term, term],
    ),
    platformPixRoutes(),
    db().first<{ paid: number; fees: number }>(
      `SELECT COALESCE(SUM(CASE WHEN status IN ('paid','refunded') THEN amount_cents END),0) AS paid,
              COALESCE(SUM(CASE WHEN status IN ('paid','refunded') THEN fee_cents END),0) AS fees FROM payments`,
    ),
  ]);
  const routes = new Map(platform.map((r) => [r.provider, r.label]));

  return (
    <>
      <PageHead title="Vendas" description={`${formatBRL(Number(totals?.paid ?? 0))} pagos no total, com ${formatBRL(Number(totals?.fees ?? 0))} em taxas.`} />
      <Flash ok={sp.ok} erro={sp.erro} />
      <div className="hub-tools">
        <Seg as="nav" aria-label="Situação">
          {['', ...statuses].map((v) => {
            const query = new URLSearchParams({ ...(v && { status: v }), ...(q && { q }) }).toString();
            return <Link key={v} href={`${HUB}/vendas${query ? `?${query}` : ''}`} className={status === v ? 'on' : ''}>{v ? PAYMENT_LABELS[v as PaymentStatus] : 'Todas'}</Link>;
          })}
        </Seg>
        <Form key={q} action={`${HUB}/vendas`} className="hub-find">
          {status ? <input type="hidden" name="status" value={status} /> : null}
          <input type="search" name="q" defaultValue={q} placeholder="Loja, comprador ou código" aria-label="Buscar venda" maxLength={80} />
          <button className="btn btn-sm" type="submit">Buscar</button>
        </Form>
      </div>
      {rows.length ? (
        <div className="table-wrap">
          <table className="hub-table">
            <thead><tr><th>Quando</th><th>Seller</th><th>Comprador</th><th>Adquirente</th><th className="right">Valor</th><th className="right">Taxa</th><th>Situação</th></tr></thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td>{formatDateTime(p.created_at)}</td>
                  <td><Link href={`${HUB}/sellers/${p.merchant_id}`}>{p.brand_name}</Link></td>
                  <td>{p.customer_name}<small>{p.customer_email}</small></td>
                  <td>{(p.provider && routes.get(p.provider)) ?? 'Sem parceiro'}</td>
                  <td className="right">{formatBRL(p.amount_cents)}</td>
                  <td className="right">{formatBRL(p.fee_cents)}</td>
                  <td><PaymentBadge status={p.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <Empty>{q ? 'Nada encontrado para essa busca.' : 'Nenhuma venda.'}</Empty>}
    </>
  );
}
