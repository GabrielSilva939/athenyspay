import Link from 'next/link';
import { requireMerchant } from '@/lib/auth';
import { getSettings } from '@/lib/domain/settings';
import { withdrawalFee } from '@/lib/domain/withdrawal-fee';
import { listTerms, methodLabel, PAYMENT_METHODS } from '@/lib/domain/terms';
import { PageHead } from '@/components/ui';
import { formatBRL } from '@/lib/util';

export const dynamic = 'force-dynamic';

export default async function TaxasPage() {
  const { merchant } = await requireMerchant();
  const [terms, fee, { withdrawalMinCents }] = await Promise.all([listTerms(merchant.id), withdrawalFee(merchant.id), getSettings()]);

  return (
    <>
      <PageHead title="Taxas e prazos" description="Taxa cobrada por método de pagamento e quando o valor recebido fica disponível para saque." />
      <div className="card">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Método</th>
                <th>Taxa</th>
                <th>Taxa fixa</th>
                <th>Prazo de liberação</th>
                <th>Situação</th>
              </tr>
            </thead>
            <tbody>
              {PAYMENT_METHODS.map((m) => {
                const t = terms.find((x) => x.method === m.id)!;
                return (
                  <tr key={m.id}>
                    <td><b>{methodLabel(m.id)}</b></td>
                    <td>{m.available ? `${(t.feeBps / 100).toFixed(2).replace('.', ',')}%` : '—'}</td>
                    <td>{m.available ? formatBRL(t.fixedFeeCents) : '—'}</td>
                    <td>{m.available ? 'Imediato (D+0), sem retenção' : '—'}</td>
                    <td>
                      <span className={`badge ${m.available ? 'badge-success' : ''}`}>{m.available ? 'Ativo' : 'Em breve'}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="small muted" style={{ marginTop: 12 }}>
          O prazo começa quando a cobrança é paga. Enquanto estiver em prazo, o valor aparece em “a liberar” no Financeiro e não pode ser sacado.
          Cada saque tem taxa de {formatBRL(fee.cents)}, debitada além do valor pedido. O saque mínimo é {formatBRL(withdrawalMinCents)}.
          Para alterar taxas ou prazos, <Link href="/dashboard/suporte?assunto=taxas">fale com o suporte</Link>.
        </p>
      </div>
    </>
  );
}
