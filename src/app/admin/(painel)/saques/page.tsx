import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { reviewWithdrawalAction } from '../../actions';
import { Empty, Flash, PageHead, WithdrawalBadge } from '@/components/ui';
import { formatBRL, formatDateTime } from '@/lib/util';
import type { WithdrawalRow } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function AdminWithdrawals({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const rows = await db().all<WithdrawalRow & { brand_name: string }>(
    `SELECT w.*, m.brand_name FROM withdrawals w JOIN merchants m ON m.id = w.merchant_id
     ORDER BY CASE w.status WHEN 'requested' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, w.created_at DESC LIMIT 200`,
  );

  return (
    <>
      <PageHead title="Saques" description="Aprove o saque, marque como pago ou rejeite. Rejeições devolvem o valor ao saldo do lojista." />
      <Flash ok={sp.ok} erro={sp.erro} />
      <div className="card">
        {rows.length === 0 ? (
          <Empty>Nenhum saque solicitado.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Solicitado</th>
                  <th>Lojista</th>
                  <th className="right">Valor</th>
                  <th>Chave Pix</th>
                  <th>Status</th>
                  <th className="right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((w) => (
                  <tr key={w.id}>
                    <td className="small">{formatDateTime(w.created_at)}</td>
                    <td>{w.brand_name}</td>
                    <td className="right">{formatBRL(w.amount_cents)}</td>
                    <td className="small mono">{w.pix_key}</td>
                    <td><WithdrawalBadge status={w.status} /></td>
                    <td className="right">
                      <div className="row" style={{ justifyContent: 'flex-end' }}>
                        {w.status === 'requested' ? (
                          <>
                            <form action={reviewWithdrawalAction}>
                              <input type="hidden" name="id" value={w.id} />
                              <input type="hidden" name="op" value="approve" />
                              <button className="btn-sm btn-primary" type="submit">Aprovar</button>
                            </form>
                            <form action={reviewWithdrawalAction}>
                              <input type="hidden" name="id" value={w.id} />
                              <input type="hidden" name="op" value="reject" />
                              <button className="btn-sm btn-danger" type="submit">Rejeitar</button>
                            </form>
                          </>
                        ) : null}
                        {w.status === 'approved' ? (
                          <>
                            <form action={reviewWithdrawalAction}>
                              <input type="hidden" name="id" value={w.id} />
                              <input type="hidden" name="op" value="paid" />
                              <button className="btn-sm btn-primary" type="submit">Marcar como pago</button>
                            </form>
                            <form action={reviewWithdrawalAction}>
                              <input type="hidden" name="id" value={w.id} />
                              <input type="hidden" name="op" value="reject" />
                              <button className="btn-sm btn-danger" type="submit">Rejeitar</button>
                            </form>
                          </>
                        ) : null}
                      </div>
                    </td>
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
