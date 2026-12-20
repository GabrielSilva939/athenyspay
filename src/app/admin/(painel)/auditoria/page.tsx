import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { Empty, PageHead } from '@/components/ui';
import { formatDateTime } from '@/lib/util';

export const dynamic = 'force-dynamic';

interface Row {
  id: string;
  merchant_id: string | null;
  actor_type: string;
  action: string;
  target: string | null;
  details: string | null;
  created_at: string;
  brand_name: string | null;
}

export default async function AuditPage() {
  await requireAdmin();
  const rows = await db().all<Row>(
    `SELECT a.*, m.brand_name FROM audit_logs a LEFT JOIN merchants m ON m.id = a.merchant_id
     ORDER BY a.created_at DESC LIMIT 300`,
  );

  return (
    <>
      <PageHead title="Auditoria" description="Trilha de todas as ações sensíveis: cadastros, taxas, cobranças, saques, chaves e webhooks." />
      <div className="card">
        {rows.length === 0 ? (
          <Empty>Nenhum evento registrado.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Quando</th>
                  <th>Ator</th>
                  <th>Ação</th>
                  <th>Lojista</th>
                  <th>Alvo</th>
                  <th>Detalhes</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="small">{formatDateTime(r.created_at)}</td>
                    <td className="small">{r.actor_type}</td>
                    <td className="mono small">{r.action}</td>
                    <td className="small">{r.brand_name ?? '—'}</td>
                    <td className="small mono muted">{r.target ? r.target.slice(0, 16) : '—'}</td>
                    <td className="small muted" style={{ maxWidth: 240, wordBreak: 'break-word' }}>{r.details ?? ''}</td>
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
