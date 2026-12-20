import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireMerchant } from '@/lib/auth';
import { getCustomer } from '@/lib/domain/customers';
import { Empty, Kpi, Money, PageHead, PaymentBadge } from '@/components/ui';
import { formatBRL, formatDateTime, maskDocument } from '@/lib/util';

export const dynamic = 'force-dynamic';

/** O segmento pode chegar ainda codificado (ex.: %40 no lugar de @). Decodifica uma vez, sem quebrar em sequências inválidas. */
function safeDecode(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export default async function CustomerDetail({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const { merchant } = await requireMerchant();
  const data = await getCustomer(merchant.id, safeDecode(key));
  if (!data) notFound();
  const { summary: s, payments } = data;
  const documents = Array.from(new Set(payments.map((p) => p.customer_document).filter(Boolean) as string[]));
  const avgCents = s.paidCount > 0 ? Math.round(s.receivedCents / s.paidCount) : 0;

  return (
    <>
      <PageHead
        title={s.name}
        description={s.email ?? 'Cliente sem e-mail informado'}
        actions={
          <Link className="btn btn-sm" href="/dashboard/clientes">
            Voltar
          </Link>
        }
      />

      <div className="grid grid-4">
        <Kpi label="Recebido" value={formatBRL(s.receivedCents)} sub="Pagamentos não reembolsados" />
        <Kpi label="Reembolsado" value={formatBRL(s.refundedCents)} sub={`${s.refundedCount} reembolso(s)`} />
        <Kpi label="Ticket médio" value={formatBRL(avgCents)} sub={`${s.paidCount} compra(s) paga(s)`} />
        <Kpi label="Pendentes" value={String(s.pendingCount)} sub="Aguardando pagamento" />
      </div>

      <div className="grid grid-2 section">
        <div className="card">
          <h2>Dados</h2>
          <table>
            <tbody>
              <tr><th>Nome</th><td className="right">{s.name}</td></tr>
              <tr><th>E-mail</th><td className="right">{s.email ?? '—'}</td></tr>
              <tr><th>Documento</th><td className="right">{documents.length ? documents.map((d) => maskDocument(d)).join(', ') : '—'}</td></tr>
              <tr><th>Primeira cobrança</th><td className="right">{formatDateTime(s.firstSeen)}</td></tr>
              <tr><th>Última cobrança</th><td className="right">{formatDateTime(s.lastSeen)}</td></tr>
            </tbody>
          </table>
        </div>

        <div className="card">
          <h2>Histórico de cobranças</h2>
          {payments.length === 0 ? (
            <Empty>Sem cobranças.</Empty>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Quando</th>
                    <th>Descrição</th>
                    <th>Status</th>
                    <th className="right">Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((p) => (
                    <tr key={p.id}>
                      <td className="small">
                        <Link href={`/dashboard/cobrancas/${p.id}`}>{formatDateTime(p.created_at)}</Link>
                      </td>
                      <td className="small muted">{p.description ?? '—'}</td>
                      <td>
                        <PaymentBadge status={p.status} />
                      </td>
                      <td className="right">
                        <Money cents={p.amount_cents} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
