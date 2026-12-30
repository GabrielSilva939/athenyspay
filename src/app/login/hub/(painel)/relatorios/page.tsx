import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';
import { getPlatformReport, REPORT_PERIODS, type ReportPeriod } from '@/lib/domain/reports';
import { Seg } from '@/components/seg';
import { Empty, Kpi, Money, PageHead } from '@/components/ui';
import { formatBRL } from '@/lib/util';

export const dynamic = 'force-dynamic';

function dayLabel(day: string): string {
  const [y, m, d] = day.split('-');
  return `${d}/${m}/${y}`;
}

export default async function AdminReports({ searchParams }: { searchParams: Promise<{ dias?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const days = (REPORT_PERIODS as readonly number[]).includes(Number(sp.dias)) ? (Number(sp.dias) as ReportPeriod) : 30;
  const report = await getPlatformReport(days);
  const t = report.totals;

  return (
    <>
      <PageHead
        title="Relatórios"
        description={`Últimos ${days} dias, por data de criação da cobrança (horário de Brasília).`}
        actions={
          <Seg as="nav" aria-label="Período">
            {REPORT_PERIODS.map((d) => (
              <Link key={d} className={d === days ? 'on' : ''} href={`/login/hub/relatorios?dias=${d}`}>
                {d} dias
              </Link>
            ))}
          </Seg>
        }
      />

      <div className="grid grid-4">
        <Kpi label="Volume cobrado" value={formatBRL(t.grossCents)} sub={`${t.paidCount} pagas · ${t.created} criadas`} />
        <Kpi label="Taxas registradas" value={formatBRL(t.feesCents)} sub={`Líquido dos lojistas: ${formatBRL(t.netCents)}`} />
        <Kpi label="Ticket médio" value={formatBRL(t.avgTicketCents)} sub="Sobre cobranças pagas" />
        <Kpi label="Conversão" value={`${t.conversionPct}%`} sub={`${t.expiredCount} vencidas · ${t.pendingCount} pendentes`} />
      </div>
      <div className="grid grid-3 section">
        <Kpi label="Reembolsado" value={formatBRL(t.refundedCents)} sub="Valor devolvido aos compradores" />
        <Kpi label="Saques pagos" value={formatBRL(t.withdrawalsPaidCents)} sub="Repassados aos lojistas no período" />
        <Kpi label="Cobranças criadas" value={String(t.created)} sub="Todos os status" />
      </div>

      <div className="grid grid-2 section">
        <div className="card">
          <h2>Por dia</h2>
          {report.daily.length === 0 ? (
            <Empty>Nenhuma cobrança no período.</Empty>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Dia</th>
                    <th className="right">Criadas</th>
                    <th className="right">Pagas</th>
                    <th className="right">Cobrado</th>
                    <th className="right">Taxas</th>
                  </tr>
                </thead>
                <tbody>
                  {report.daily.map((r) => (
                    <tr key={r.day}>
                      <td>{dayLabel(r.day)}</td>
                      <td className="right">{r.created}</td>
                      <td className="right">{r.paid}</td>
                      <td className="right"><Money cents={r.grossCents} /></td>
                      <td className="right muted"><Money cents={r.feesCents} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card">
          <h2>Maiores lojistas</h2>
          {report.topMerchants.length === 0 ? (
            <Empty>Nenhuma venda no período.</Empty>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Lojista</th>
                    <th className="right">Pagas</th>
                    <th className="right">Cobrado</th>
                    <th className="right">Taxas</th>
                  </tr>
                </thead>
                <tbody>
                  {report.topMerchants.map((m) => (
                    <tr key={m.id}>
                      <td>{m.brandName}</td>
                      <td className="right">{m.paid}</td>
                      <td className="right"><Money cents={m.grossCents} /></td>
                      <td className="right muted"><Money cents={m.feesCents} /></td>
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
