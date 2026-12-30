import Link from 'next/link';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { HUB } from '@/lib/domain/hub';
import { periodStart } from '@/lib/domain/admin-metrics';
import { Seg } from '@/components/seg';
import { Empty, MerchantBadge, PageHead } from '@/components/ui';
import { formatBRL, formatDateTime } from '@/lib/util';
import type { MerchantRow } from '@/lib/types';

export const dynamic = 'force-dynamic';

const FILTERS = [
  ['', 'Todos'],
  ['under_review', 'Para aprovar'],
  ['approved', 'Ativos'],
  ['incomplete', 'Incompletos'],
  ['rejected', 'Rejeitados'],
  ['suspended', 'Bloqueados'],
  ['excluidas', 'Excluídos'],
] as const;

type Row = MerchantRow & { email: string; balance: number; sold: number; person_name: string | null; closed_at: string | null; closed_email: string | null };

export default async function HubSellers({ searchParams }: { searchParams: Promise<{ status?: string; q?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const status = FILTERS.find(([v]) => v === sp.status)?.[0] ?? '';
  // Busca por loja, e-mail, responsável ou razão social. Os curingas % e _ são tratados como texto comum.
  const q = (sp.q ?? '').trim().slice(0, 80);
  const term = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  const closed = status === 'excluidas';
  const where = [`k.closed_at IS ${closed ? 'NOT ' : ''}NULL`];
  const params: string[] = [];
  if (status && !closed) {
    where.push('m.status = ?');
    params.push(status);
  }
  if (q) {
    const fields = ['m.brand_name', 'COALESCE(k.closed_email, u.email)', "COALESCE(p.responsible_name, '')", "COALESCE(m.legal_name, '')"];
    where.push(`(${fields.map((f) => `LOWER(${f}) LIKE LOWER(?) ESCAPE '\\'`).join(' OR ')})`);
    params.push(...fields.map(() => term));
  }
  const rows = await db().all<Row>(
    `SELECT m.*, u.email, k.closed_at, k.closed_email, p.responsible_name AS person_name, COALESCE(t.fee_bps, m.fee_bps) AS fee_bps,
            COALESCE(t.fixed_fee_cents, m.fixed_fee_cents) AS fixed_fee_cents, COALESCE(l.balance, 0) AS balance, COALESCE(s.sold, 0) AS sold
       FROM merchants m JOIN users u ON u.id = m.user_id
       LEFT JOIN merchant_profiles p ON p.merchant_id = m.id
       LEFT JOIN merchant_method_terms t ON t.merchant_id = m.id AND t.method = 'pix'
       LEFT JOIN merchant_controls k ON k.merchant_id = m.id
       LEFT JOIN (SELECT merchant_id, SUM(amount_cents) AS balance FROM ledger_entries GROUP BY merchant_id) l ON l.merchant_id = m.id
       LEFT JOIN (SELECT merchant_id, SUM(amount_cents) AS sold FROM payments WHERE status = 'paid' AND paid_at >= ? GROUP BY merchant_id) s ON s.merchant_id = m.id
      WHERE ${where.join(' AND ')}
      ORDER BY m.status = 'under_review' DESC, sold DESC, m.updated_at DESC LIMIT 300`,
    [periodStart('30'), ...params],
  );
  const href = (v: string) => {
    const s = new URLSearchParams({ ...(v && { status: v }), ...(q && { q }) }).toString();
    return `${HUB}/sellers${s ? `?${s}` : ''}`;
  };

  return (
    <>
      <PageHead title="Sellers" description="Aprove cadastros, mude taxas, bloqueie ou exclua contas." />
      <div className="hub-tools">
        <Seg as="nav" aria-label="Situação">{FILTERS.map(([v, label]) => <Link key={v} href={href(v)} className={v === status ? 'on' : ''}>{label}</Link>)}</Seg>
        <form method="get" className="hub-find">
          {status ? <input type="hidden" name="status" value={status} /> : null}
          <input type="search" name="q" defaultValue={q} placeholder="Loja, e-mail ou nome" aria-label="Buscar seller" maxLength={80} />
          <button className="btn btn-sm" type="submit">Buscar</button>
        </form>
      </div>
      {rows.length ? (
        <div className="table-wrap">
          <table className="hub-table">
            <thead><tr><th>Loja</th><th>Responsável</th><th>Situação</th><th className="right">Taxa</th><th className="right">Vendeu em 30 dias</th><th className="right">Saldo</th></tr></thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id}>
                  <td><Link href={`${HUB}/sellers/${m.id}`}><b>{m.brand_name}</b></Link><small>{m.closed_email ?? m.email}</small></td>
                  <td>{m.person_name ?? m.legal_name ?? 'Não informado'}</td>
                  <td>{m.closed_at ? <span className="badge">Excluída em {formatDateTime(m.closed_at).slice(0, 10)}</span> : <MerchantBadge status={m.status} />}</td>
                  <td className="right">{(m.fee_bps / 100).toFixed(2).replace('.', ',')}% + {formatBRL(m.fixed_fee_cents)}</td>
                  <td className="right">{formatBRL(Number(m.sold))}</td>
                  <td className="right">{formatBRL(Number(m.balance))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <Empty>{q ? `Nenhum seller encontrado para "${q}".` : 'Nenhum seller nesta situação.'}</Empty>}
    </>
  );
}
