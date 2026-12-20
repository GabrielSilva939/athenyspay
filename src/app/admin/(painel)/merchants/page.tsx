import Link from 'next/link';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { Empty, MerchantBadge, PageHead } from '@/components/ui';
import { formatBRL, formatDateTime, maskDocument } from '@/lib/util';
import type { MerchantRow } from '@/lib/types';

export const dynamic = 'force-dynamic';

const FILTERS: [string, string][] = [
  ['', 'Todos'],
  ['under_review', 'Cadastros para aprovar'],
  ['approved', 'Sellers ativos'],
  ['rejected', 'Rejeitados'],
  ['suspended', 'Suspensos'],
  ['incomplete', 'Incompletos'],
];

type Row = MerchantRow & { email: string; balance: number; person_name: string | null };

export default async function MerchantsPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const status = FILTERS.some(([v]) => v === sp.status) ? sp.status ?? '' : '';
  // Busca por e-mail, nome pessoal (responsável) ou razão social. Os curingas % e _ são tratados como texto comum.
  const q = (sp.q ?? '').trim().slice(0, 80);
  const term = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;

  const where: string[] = [];
  const params: (string | number)[] = [];
  if (status) {
    where.push('m.status = ?');
    params.push(status);
  }
  if (q) {
    where.push(
      `(LOWER(u.email) LIKE LOWER(?) ESCAPE '\\' OR LOWER(COALESCE(p.responsible_name, '')) LIKE LOWER(?) ESCAPE '\\' OR LOWER(COALESCE(m.legal_name, '')) LIKE LOWER(?) ESCAPE '\\')`,
    );
    params.push(term, term, term);
  }

  const rows = await db().all<Row>(
    `SELECT m.*, u.email, p.responsible_name AS person_name,
            COALESCE((SELECT SUM(amount_cents) FROM ledger_entries l WHERE l.merchant_id = m.id), 0) AS balance
     FROM merchants m
     JOIN users u ON u.id = m.user_id
     LEFT JOIN merchant_profiles p ON p.merchant_id = m.id
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY m.updated_at DESC LIMIT 300`,
    params,
  );

  const qParam = q ? `&q=${encodeURIComponent(q)}` : '';
  const statusParam = status ? `status=${status}` : '';

  return (
    <>
      <PageHead title="Lojistas" description="Revise cadastros, aprove contas e ajuste taxas." />
      <div className="card">
        <form method="get" className="row" style={{ marginBottom: 14, gap: 8, flexWrap: 'wrap' }}>
          {status ? <input type="hidden" name="status" value={status} /> : null}
          <input
            type="search"
            name="q"
            defaultValue={q}
            placeholder="Buscar por e-mail ou nome do seller"
            aria-label="Buscar seller por e-mail ou nome"
            maxLength={80}
            style={{ flex: '1 1 260px', minWidth: 0 }}
          />
          <button className="btn btn-sm btn-primary" type="submit">Buscar</button>
          {q ? <Link className="btn btn-sm" href={`/admin/merchants${status ? `?status=${status}` : ''}`}>Limpar</Link> : null}
        </form>
        <div className="row" style={{ marginBottom: 14 }}>
          {FILTERS.map(([v, label]) => (
            <Link
              key={v || 'all'}
              href={`/admin/merchants${v || qParam ? `?${v ? `status=${v}` : ''}${v && qParam ? '&' : ''}${qParam.slice(1)}` : ''}`}
              className={`btn btn-sm ${status === v ? 'btn-primary' : ''}`}
            >
              {label}
            </Link>
          ))}
        </div>
        {q ? <p className="small muted" style={{ marginTop: 0 }}>{rows.length} resultado(s) para &quot;{q}&quot;{statusParam ? ' neste filtro' : ''}.</p> : null}
        {rows.length === 0 ? (
          <Empty>{q ? 'Nenhum seller encontrado para essa busca.' : 'Nenhum lojista neste filtro.'}</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Marca</th>
                  <th>Nome</th>
                  <th>E-mail</th>
                  <th>Documento</th>
                  <th>Status</th>
                  <th className="right">Taxa</th>
                  <th className="right">Saldo</th>
                  <th>Atualizado</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <Link href={`/admin/merchants/${m.id}`}>{m.brand_name}</Link>
                    </td>
                    <td>{m.person_name ?? m.legal_name ?? '—'}</td>
                    <td className="small">{m.email}</td>
                    <td className="small mono">{maskDocument(m.document)}</td>
                    <td>
                      <MerchantBadge status={m.status} />
                    </td>
                    <td className="right small">
                      {(m.fee_bps / 100).toFixed(2).replace('.', ',')}% + {formatBRL(m.fixed_fee_cents)}
                    </td>
                    <td className="right">{formatBRL(Number(m.balance))}</td>
                    <td className="small">{formatDateTime(m.updated_at)}</td>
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
