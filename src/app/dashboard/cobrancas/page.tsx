import Link from 'next/link';
import { requireMerchant } from '@/lib/auth';
import { listPayments } from '@/lib/domain/payments';
import { parseDateParam } from '@/lib/util';
import { Empty, Flash, Money, PageHead, PaymentBadge } from '@/components/ui';
import { formatDateTime } from '@/lib/util';
import type { PaymentStatus } from '@/lib/types';

export const dynamic = 'force-dynamic';

const FILTERS: [string, string][] = [
  ['', 'Todas'],
  ['pending', 'Aguardando'],
  ['paid', 'Pagas'],
  ['expired', 'Expiradas'],
  ['refunded', 'Reembolsadas'],
];

function dateRange(de?: string, ate?: string): { createdFrom?: string; createdTo?: string } {
  const out: { createdFrom?: string; createdTo?: string } = {};
  try {
    if (de && /^\d{4}-\d{2}-\d{2}$/.test(de)) out.createdFrom = parseDateParam(de, 'de', false);
    if (ate && /^\d{4}-\d{2}-\d{2}$/.test(ate)) out.createdTo = parseDateParam(ate, 'ate', true);
  } catch {
    /* datas inválidas são ignoradas na listagem */
  }
  return out;
}

export default async function PaymentsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string; ok?: string; erro?: string; de?: string; ate?: string }>;
}) {
  const { merchant } = await requireMerchant();
  const sp = await searchParams;
  const status = (FILTERS.some(([v]) => v === sp.status) ? sp.status : '') as PaymentStatus | '';
  const range = dateRange(sp.de, sp.ate);
  const rows = await listPayments({ merchantId: merchant.id, status, search: sp.q, limit: 200, ...range });
  const exportQs = new URLSearchParams({ ...(status ? { status } : {}), ...(sp.q ? { q: sp.q } : {}), ...(sp.de ? { de: sp.de } : {}), ...(sp.ate ? { ate: sp.ate } : {}) }).toString();

  return (
    <>
      <PageHead
        title="Cobranças"
        description="Todas as cobranças Pix criadas pela sua conta, pela API e pelos links de pagamento."
        actions={
          <Link className="btn btn-primary" href="/dashboard/cobrancas/nova">
            + Nova cobrança
          </Link>
        }
      />
      <Flash ok={sp.ok} erro={sp.erro} />

      <div className="card">
        <div className="spread" style={{ marginBottom: 14 }}>
          <div className="row">
            {FILTERS.map(([value, label]) => (
              <Link
                key={value || 'all'}
                href={`/dashboard/cobrancas${value ? `?status=${value}` : ''}`}
                className={`btn btn-sm ${status === value ? 'btn-primary' : ''}`}
              >
                {label}
              </Link>
            ))}
          </div>
          <form className="inline-form" action="/dashboard/cobrancas">
            {status ? <input type="hidden" name="status" value={status} /> : null}
            <input type="date" name="de" defaultValue={sp.de ?? ''} aria-label="Data inicial" />
            <input type="date" name="ate" defaultValue={sp.ate ?? ''} aria-label="Data final" />
            <input name="q" defaultValue={sp.q ?? ''} placeholder="Buscar por cliente, e-mail ou ID" style={{ minWidth: 240 }} />
            <button type="submit" className="btn-sm">Filtrar</button>
            <a className="btn-sm" href={`/dashboard/cobrancas/exportar?${exportQs}`}>Exportar CSV</a>
          </form>
        </div>

        {rows.length === 0 ? (
          <Empty>Nenhuma cobrança encontrada com estes filtros.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Criada em</th>
                  <th>Cliente</th>
                  <th>Descrição</th>
                  <th className="right">Valor</th>
                  <th className="right">Taxa</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.id}>
                    <td className="small">{formatDateTime(p.created_at)}</td>
                    <td>
                      <Link href={`/dashboard/cobrancas/${p.id}`}>{p.customer_name}</Link>
                      <div className="small muted">{p.customer_email ?? ''}</div>
                    </td>
                    <td className="small">{p.description ?? '—'}</td>
                    <td className="right">
                      <Money cents={p.amount_cents} />
                    </td>
                    <td className="right small muted">
                      <Money cents={p.fee_cents} />
                    </td>
                    <td>
                      <PaymentBadge status={p.status} />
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
