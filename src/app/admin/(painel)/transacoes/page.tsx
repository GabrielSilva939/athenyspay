import Link from 'next/link';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { Empty, Flash, PageHead, PaymentBadge } from '@/components/ui';
import { formatBRL, formatDateTime } from '@/lib/util';
import type { PaymentRow } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function AdminTransactions({ searchParams }: { searchParams: Promise<{ status?: string; ok?: string; erro?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const statuses = ['pending', 'paid', 'expired', 'refunded'];
  const status = statuses.includes(sp.status ?? '') ? (sp.status as string) : '';
  const rows = await db().all<PaymentRow & { brand_name: string }>(
    `SELECT p.*, m.brand_name FROM payments p JOIN merchants m ON m.id = p.merchant_id
     ${status ? 'WHERE p.status = ?' : ''} ORDER BY p.created_at DESC LIMIT 300`,
    status ? [status] : [],
  );
  const totals = await db().first<{ paid: number; fees: number }>(
    `SELECT COALESCE(SUM(CASE WHEN status IN ('paid','refunded') THEN amount_cents END),0) AS paid,
            COALESCE(SUM(CASE WHEN status IN ('paid','refunded') THEN fee_cents END),0) AS fees FROM payments`,
  );

  return (
    <>
      <PageHead title="Transações" description={`Volume: ${formatBRL(Number(totals?.paid ?? 0))} · Taxas: ${formatBRL(Number(totals?.fees ?? 0))}`} />
      <Flash ok={sp.ok} erro={sp.erro} />
      <div className="card">
        <div className="row" style={{ marginBottom: 14 }}>
          {[['', 'Todas'], ...statuses.map((s) => [s, s])].map(([v, label]) => (
            <Link key={v || 'all'} href={`/admin/transacoes${v ? `?status=${v}` : ''}`} className={`btn btn-sm ${status === v ? 'btn-primary' : ''}`}>
              {label}
            </Link>
          ))}
        </div>
        {rows.length === 0 ? (
          <Empty>Nenhuma transação.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Criada</th>
                  <th>Lojista</th>
                  <th>Cliente</th>
                  <th className="right">Valor</th>
                  <th className="right">Taxa</th>
                  <th>Status</th>
                  <th className="small">ID</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.id}>
                    <td className="small">{formatDateTime(p.created_at)}</td>
                    <td>
                      <Link href={`/admin/merchants/${p.merchant_id}`}>{p.brand_name}</Link>
                    </td>
                    <td>{p.customer_name}</td>
                    <td className="right">{formatBRL(p.amount_cents)}</td>
                    <td className="right small muted">{formatBRL(p.fee_cents)}</td>
                    <td><PaymentBadge status={p.status} /></td>
                    <td className="small mono muted">{p.id.slice(0, 14)}…</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
