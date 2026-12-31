import Form from 'next/form';
import Link from 'next/link';
import { requireMerchant } from '@/lib/auth';
import { listCustomers } from '@/lib/domain/customers';
import { Empty, Money, PageHead } from '@/components/ui';
import { formatDateTime } from '@/lib/util';

export const dynamic = 'force-dynamic';

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { merchant } = await requireMerchant();
  const sp = await searchParams;
  const q = (sp.q ?? '').slice(0, 80);
  const customers = await listCustomers(merchant.id, { search: q, limit: 300 });

  return (
    <>
      <PageHead title="Clientes" description="Compradores agrupados por e-mail. Quem não informou e-mail aparece pelo nome." />
      <div className="card">
        <Form key={q} className="inline-form" action="/dashboard/clientes" style={{ marginBottom: 12 }}>
          <input name="q" defaultValue={q} placeholder="Buscar por nome ou e-mail" aria-label="Buscar cliente" />
          <button type="submit" className="btn-sm">Buscar</button>
          {q ? <Link className="btn-sm btn-quiet" href="/dashboard/clientes">Limpar</Link> : null}
        </Form>
        {customers.length === 0 ? (
          <Empty>{q ? 'Nenhum cliente encontrado para esta busca.' : 'Nenhum cliente ainda. Eles aparecem automaticamente após a primeira cobrança.'}</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th>E-mail</th>
                  <th className="right">Cobranças</th>
                  <th className="right">Pagas</th>
                  <th className="right">Recebido</th>
                  <th>Última cobrança</th>
                </tr>
              </thead>
              <tbody>
                {customers.map((c) => (
                  <tr key={c.key}>
                    <td>
                      <Link href={`/dashboard/clientes/${encodeURIComponent(c.key)}`}>{c.name}</Link>
                    </td>
                    <td className="small">{c.email ?? '—'}</td>
                    <td className="right">{c.payments}</td>
                    <td className="right">{c.paidCount}</td>
                    <td className="right">
                      <Money cents={c.receivedCents} />
                    </td>
                    <td className="small">{formatDateTime(c.lastSeen)}</td>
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
