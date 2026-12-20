import Link from 'next/link';
import { requireMerchant } from '@/lib/auth';
import { listExpiredPayments, recoveryStats } from '@/lib/domain/recovery';
import { CopyButton } from '@/components/client-ui';
import { Empty, Flash, Kpi, Money, PageHead } from '@/components/ui';
import { appUrl, formatBRL, formatDateTime } from '@/lib/util';
import { recoverPaymentAction } from './actions';
import { canOperate } from '@/lib/domain/users';

export const dynamic = 'force-dynamic';

export default async function RecoveryPage({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string; novo?: string }> }) {
  const { merchant } = await requireMerchant();
  const sp = await searchParams;
  const [rows, stats] = await Promise.all([listExpiredPayments(merchant.id), recoveryStats(merchant.id)]);
  const base = appUrl();
  const newLink = sp.novo ? `${base}/pay/${sp.novo}` : null;
  const rate = stats.attempts > 0 ? Math.round((stats.recoveredPaid / stats.attempts) * 100) : 0;

  return (
    <>
      <PageHead
        title="Recuperação de Pix"
        description="Cobranças vencidas sem pagamento. Gere uma nova cobrança para o mesmo comprador, valor e link."
      />
      <Flash ok={sp.ok} erro={sp.erro} />

      {newLink ? (
        <div className="card" style={{ borderColor: 'var(--orange)', marginBottom: 16 }}>
          <h2>Novo link de pagamento</h2>
          <p className="small muted">Envie este link ao comprador. Ele abre o checkout com um novo QR Code Pix.</p>
          <div className="code" style={{ color: 'var(--text)' }}>{newLink}</div>
          <div className="row" style={{ marginTop: 10 }}>
            <CopyButton text={newLink} label="Copiar link" className="btn btn-primary btn-sm" />
            <a
              className="btn btn-sm"
              target="_blank"
              rel="noopener noreferrer"
              href={`https://wa.me/?text=${encodeURIComponent(`Olá! Seu pagamento ainda está pendente. Pague com Pix por aqui: ${newLink}`)}`}
            >
              Enviar pelo WhatsApp
            </a>
            <Link className="btn btn-sm" href={`/pay/${sp.novo}`} target="_blank">Abrir checkout</Link>
          </div>
        </div>
      ) : null}

      <div className="grid grid-4">
        <Kpi label="Vencidas sem recuperação" value={String(stats.openExpired)} sub={formatBRL(stats.openExpiredValueCents)} />
        <Kpi label="Tentativas" value={String(stats.attempts)} sub={`${stats.recoveredPending} aguardando pagamento`} />
        <Kpi label="Recuperadas (pagas)" value={String(stats.recoveredPaid)} sub={formatBRL(stats.recoveredValueCents)} />
        <Kpi label="Taxa de recuperação" value={`${rate}%`} sub="Pagas sobre tentativas" />
      </div>

      <div className="card section">
        <h2>Cobranças vencidas</h2>
        {rows.length === 0 ? (
          <Empty>Nenhuma cobrança vencida. Quando um Pix expirar, ele aparece aqui.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Vencimento</th>
                  <th>Comprador</th>
                  <th>Descrição</th>
                  <th className="right">Valor</th>
                  <th>Recuperação</th>
                  <th className="right">Ação</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.id}>
                    <td className="small">{formatDateTime(p.expires_at)}</td>
                    <td>
                      <Link href={`/dashboard/cobrancas/${p.id}`}>{p.customer_name}</Link>
                      <div className="small muted">{p.customer_email ?? 'sem e-mail'}</div>
                    </td>
                    <td className="small muted">{p.description ?? '—'}</td>
                    <td className="right">
                      <Money cents={p.amount_cents} />
                    </td>
                    <td>
                      {p.recovered_payment_id ? (
                        <Link className="badge badge-warn" href={`/dashboard/cobrancas/${p.recovered_payment_id}`}>
                          {p.recovered_status === 'paid' ? 'Recuperada e paga' : 'Nova cobrança gerada'}
                        </Link>
                      ) : (
                        <span className="small muted">Não tentada</span>
                      )}
                    </td>
                    <td className="right">
                      {!p.recovered_payment_id ? (
                        <form action={recoverPaymentAction}>
                          <input type="hidden" name="id" value={p.id} />
                          <button className="btn-sm btn-primary" type="submit" disabled={!canOperate(merchant)}>
                            Gerar novo Pix
                          </button>
                        </form>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="small muted" style={{ marginTop: 10 }}>
        O envio automático de lembretes por e-mail ainda não está disponível. Por enquanto, envie o link manualmente ou pelo WhatsApp.
      </p>
    </>
  );
}
