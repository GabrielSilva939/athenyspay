import Link from 'next/link';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { ADMIN_PERIODS, getAdminOverview, parsePeriod } from '@/lib/domain/admin-metrics';
import { Empty, Kpi, PageHead, MerchantBadge, PaymentBadge } from '@/components/ui';
import { formatBRL, formatDateTime } from '@/lib/util';
import type { MerchantRow, PaymentRow } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function AdminHome({ searchParams }: { searchParams: Promise<{ periodo?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const period = parsePeriod(sp.periodo);
  const [overview, pendingMerchants, recent] = await Promise.all([
    getAdminOverview(period),
    db().all<MerchantRow>(`SELECT * FROM merchants WHERE status = 'under_review' ORDER BY updated_at LIMIT 8`),
    db().all<PaymentRow & { brand_name: string }>(
      `SELECT p.*, m.brand_name FROM payments p JOIN merchants m ON m.id = p.merchant_id ORDER BY p.created_at DESC LIMIT 8`,
    ),
  ]);
  const periodLabel = ADMIN_PERIODS.find((p) => p.id === period)?.label ?? '';

  return (
    <>
      <PageHead title="Visão geral da plataforma" description="Cadastros, volume, taxas e fila de análise." />
      <div className="card" style={{ marginBottom: 18 }}>
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          <span className="small muted">Período:</span>
          {ADMIN_PERIODS.map((p) => (
            <Link key={p.id} href={`/admin?periodo=${p.id}`} className={`btn-sm${p.id === period ? ' btn-primary' : ''}`}>
              {p.label}
            </Link>
          ))}
        </div>
      </div>

      <h2 className="small muted" style={{ textTransform: 'uppercase', letterSpacing: '0.08em' }}>Sellers</h2>
      <div className="grid grid-4">
        <Kpi label="Sellers cadastrados" value={overview.sellers.total} sub={`${overview.sellers.incomplete} com cadastro incompleto`} />
        <Kpi label="Cadastros para aprovar" value={overview.sellers.pendingReview} sub="Em análise agora" />
        <Kpi label="Sellers ativos" value={overview.sellers.active} sub="Aprovados e liberados" />
        <Kpi label="Sellers inativos" value={overview.sellers.inactive} sub="Suspensos ou rejeitados" />
      </div>

      <h2 className="small muted section" style={{ textTransform: 'uppercase', letterSpacing: '0.08em' }}>Saques</h2>
      <div className="grid grid-4">
        <Kpi label="Saques para aprovar" value={overview.withdrawalsPending.count} sub={formatBRL(overview.withdrawalsPending.cents)} />
        <Kpi label="Aprovados aguardando pagamento" value={overview.withdrawalsApproved.count} sub={formatBRL(overview.withdrawalsApproved.cents)} />
      </div>

      <h2 className="small muted section" style={{ textTransform: 'uppercase', letterSpacing: '0.08em' }}>Faturamento · {periodLabel}</h2>
      <div className="grid grid-4">
        <Kpi label="Faturado pelos sellers" value={formatBRL(overview.period.billedCents)} sub={`${overview.period.billedCount} cobranças pagas`} />
        <Kpi label="Minha parte (total)" value={formatBRL(overview.period.platformCents)} sub="Soma das taxas do período" />
        <Kpi label="Taxas Pix" value={formatBRL(overview.period.pixFeesCents)} sub="7,77% + R$ 3,80 por transação" />
        <Kpi label="Taxas de saque" value={formatBRL(overview.period.withdrawalFeesCents)} sub="R$ 10,00 por saque" />
      </div>

      <div className="grid grid-2 section">
        <div className="card">
          <div className="spread">
            <h2>Fila de análise</h2>
            <Link href="/admin/merchants?status=under_review">Ver todos</Link>
          </div>
          {pendingMerchants.length === 0 ? (
            <Empty>Nenhum cadastro aguardando análise.</Empty>
          ) : (
            pendingMerchants.map((m) => (
              <Link key={m.id} href={`/admin/merchants/${m.id}`} className="list-item" style={{ color: 'inherit' }}>
                <div>
                  <strong>{m.brand_name}</strong>
                  <div className="small muted">{m.legal_name ?? 'Razão social pendente'}</div>
                </div>
                <MerchantBadge status={m.status} />
              </Link>
            ))
          )}
        </div>
        <div className="card">
          <div className="spread">
            <h2>Transações recentes</h2>
            <Link href="/admin/transacoes">Ver todas</Link>
          </div>
          {recent.length === 0 ? (
            <Empty>Nenhuma transação ainda.</Empty>
          ) : (
            recent.map((p) => (
              <div className="list-item" key={p.id}>
                <div>
                  <strong>{p.brand_name}</strong>
                  <div className="small muted">
                    {p.customer_name} · {formatDateTime(p.created_at)}
                  </div>
                </div>
                <div className="right">
                  <div>{formatBRL(p.amount_cents)}</div>
                  <PaymentBadge status={p.status} />
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </>
  );
}
