import Link from 'next/link';
import { requireMerchant } from '@/lib/auth';
import { getMerchantStats, listPayments } from '@/lib/domain/payments';
import { getAvailableBalanceCents, pendingIncomingCents } from '@/lib/domain/ledger';
import { acquirerNotice } from '@/lib/domain/pix-route';
import { isDemoEmail } from '@/lib/demo';
import { Empty, Kpi, Money, PageHead, PaymentBadge } from '@/components/ui';
import { formatDateTime, formatBRL } from '@/lib/util';
import { PlaquesBelt } from '@/components/plaques-belt';
import { WeekChart } from '@/components/week-chart';
import { CardTilt } from '@/components/card-tilt';
import { AccountTrack } from '@/components/account-track';
import { cadastroProgress, getProfile } from '@/lib/domain/profile';
import { getKycItems } from '@/lib/domain/kyc';
import { approvalRequired } from '@/lib/domain/users';

export const dynamic = 'force-dynamic';

export default async function DashboardHome() {
  const { user, merchant } = await requireMerchant();
  const demo = isDemoEmail(user.email);
  const approved = merchant.status === 'approved';
  const [stats, balance, recent, demoPending, paused, profile, kyc] = await Promise.all([
    getMerchantStats(merchant.id),
    getAvailableBalanceCents(merchant.id),
    listPayments({ merchantId: merchant.id, limit: 6 }),
    demo ? pendingIncomingCents(merchant.id) : Promise.resolve(0),
    acquirerNotice(merchant.id),
    approved ? null : getProfile(merchant.id),
    approved ? null : getKycItems(merchant),
  ]);

  const steps = kyc ? cadastroProgress(merchant, profile, kyc) : null;

  return (
    <CardTilt className="home">
      <PlaquesBelt paidCents={stats.paidCents} />
      {steps && !approvalRequired() && merchant.status !== 'rejected' && merchant.status !== 'suspended' ? (
        <div className="notice" style={{ marginBottom: 14 }}>
          <strong>Modo de teste:</strong> produtos, checkouts e cobranças estão liberados sem envio de documentos. Saques continuam exigindo o cadastro aprovado.
        </div>
      ) : null}
      {steps ? <AccountTrack status={merchant.status} reason={merchant.status_reason} steps={steps} /> : null}
      {paused === 'blocked' ? (
        <div className="notice"><strong>Seu Pix ainda não está liberado.</strong> A equipe da Athenys libera na aprovação do cadastro. <Link href="/dashboard/suporte?assunto=rotas">Falar com o suporte</Link></div>
      ) : paused ? (
        <div className="notice"><strong>{paused.label} em manutenção.</strong> Estamos arrumando. Enquanto isso, seu Pix sai pela {paused.using}. <Link href="/dashboard/adquirentes">Ver adquirentes</Link></div>
      ) : null}
      <PageHead
        title="Visão geral"
        description="Acompanhe seu faturamento, saldo e cobranças recentes."
        actions={
          <Link className="btn btn-primary" href="/dashboard/cobrancas/nova">
            + Nova cobrança
          </Link>
        }
      />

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
          <WeekChart days={stats.daily} />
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
    </CardTilt>
  );
}
