import Link from 'next/link';
import { requireMerchant } from '@/lib/auth';
import { getMerchantStats, listPayments } from '@/lib/domain/payments';
import { getAvailableBalanceCents, pendingIncomingCents } from '@/lib/domain/ledger';
import { isDemoEmail } from '@/lib/demo';
import { Bars, Empty, Kpi, Money, PageHead, PaymentBadge } from '@/components/ui';
import { formatDateTime, formatBRL } from '@/lib/util';

export const dynamic = 'force-dynamic';

export default async function DashboardHome() {
  const { user, merchant } = await requireMerchant();
  const demo = isDemoEmail(user.email);
  const [stats, balance, recent, demoPending] = await Promise.all([
    getMerchantStats(merchant.id),
    getAvailableBalanceCents(merchant.id),
    listPayments({ merchantId: merchant.id, limit: 6 }),
    demo ? pendingIncomingCents(merchant.id) : Promise.resolve(0),
  ]);

  return (
    <>
      <PageHead
        title="Visão geral"
        description="Acompanhe seu faturamento, saldo e cobranças recentes."
        actions={
          <Link className="btn btn-primary" href="/dashboard/cobrancas/nova">
            + Nova cobrança
          </Link>
        }
      />

      <div className="ath-banner">
        <img src="/img/conquistas-banner.webp" width={1600} height={583} alt="As seis placas de conquista Athenys, de Hermes (R$ 10 mil) a Zeus (R$ 10 milhões), num palco iluminado." />
        <div className="txt">
          <small>Conquistas Athenys</small>
          <b>Cada meta, uma placa.</b>
          <span>De Hermes, nos R$ 10 mil, a Zeus, nos R$ 10 milhões em faturamento.</span>
        </div>
      </div>

      <div className="grid grid-4">
        <Kpi label="Recebido (pago)" value={formatBRL(stats.paidCents)} sub={`${stats.paidCount} cobranças pagas`} />
        <Kpi label="Saldo disponível" value={formatBRL(balance)} sub="Já descontadas as taxas e liberado para saque" />
        <Kpi
          label="Aguardando Pix"
          value={demo ? formatBRL(demoPending) : stats.pendingCount}
          sub="Cobranças em aberto"
        />
        <Kpi label="Conversão" value={`${stats.conversionPct.toFixed(1).replace('.', ',')}%`} sub={`${stats.totalCount} cobranças criadas`} />
      </div>

      <div className="grid grid-2 section">
        <div className="card">
          <h2>Vendas dos últimos 7 dias</h2>
          <p className="small">Valores confirmados por dia (horário de Brasília).</p>
          <Bars data={stats.daily.map((d) => ({ label: d.label, cents: d.cents }))} />
        </div>
        <div className="card">
          <div className="spread">
            <h2>Cobranças recentes</h2>
            <Link href="/dashboard/cobrancas" className="small">Ver todas</Link>
          </div>
          {recent.length === 0 ? (
            <Empty>Nenhuma cobrança ainda. Crie a primeira ou compartilhe um link de pagamento.</Empty>
          ) : (
            recent.map((p) => (
              <Link key={p.id} href={`/dashboard/cobrancas/${p.id}`} className="list-item" style={{ color: 'inherit' }}>
                <div>
                  <strong>{p.customer_name}</strong>
                  <div className="small muted">{formatDateTime(p.created_at)}</div>
                </div>
                <div className="right">
                  <div>
                    <Money cents={p.amount_cents} />
                  </div>
                  <PaymentBadge status={p.status} />
                </div>
              </Link>
            ))
          )}
        </div>
      </div>
    </>
  );
}
