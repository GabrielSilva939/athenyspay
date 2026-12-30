import Link from 'next/link';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { ADMIN_PERIODS, getAdminOverview, getHubTotals, parsePeriod } from '@/lib/domain/admin-metrics';
import { HUB } from '@/lib/domain/hub';
import { platformPixRoutes } from '@/lib/domain/pix-route';
import { DayBars } from '@/components/hub-chart';
import { Seg } from '@/components/seg';
import { Empty, PaymentBadge } from '@/components/ui';
import { formatBRL, formatDateTime } from '@/lib/util';
import type { PaymentRow } from '@/lib/types';

export const dynamic = 'force-dynamic';

const pct = (n: number) => `${(n * 100).toFixed(1).replace('.', ',')}%`;
const many = (n: number, one: string, other: string) => `${n} ${n === 1 ? one : other}`;

export default async function HubHome({ searchParams }: { searchParams: Promise<{ periodo?: string }> }) {
  await requireAdmin();
  const period = parsePeriod((await searchParams).periodo);
  const [o, t, routes, recent] = await Promise.all([
    getAdminOverview(period),
    getHubTotals(period),
    platformPixRoutes(),
    db().all<PaymentRow & { brand_name: string }>(
      `SELECT p.*, m.brand_name FROM payments p JOIN merchants m ON m.id = p.merchant_id ORDER BY p.created_at DESC LIMIT 8`,
    ),
  ]);
  const queues = [
    { href: `${HUB}/sellers?status=under_review`, n: o.sellers.pendingReview, label: 'Cadastros para aprovar', sub: `${many(o.sellers.active, 'seller ativo', 'sellers ativos')} de ${o.sellers.total}` },
    { href: `${HUB}/saques`, n: o.withdrawalsPending.count + o.withdrawalsApproved.count, label: 'Saques em aberto', sub: formatBRL(o.withdrawalsPending.cents + o.withdrawalsApproved.cents) },
    { href: `${HUB}/suporte`, n: t.tickets, label: 'Mensagens sem resposta', sub: 'Suporte dos sellers' },
  ];

  return (
    <div className="hub">
      <div className="hub-top">
        <section>
          <h1>Vendas no total</h1>
          <p className="hub-big">{formatBRL(t.soldCents)}</p>
          <p>{many(t.soldCount, 'venda paga', 'vendas pagas')} desde o começo. Hoje: <b>{formatBRL(t.todayCents)}</b> em {many(t.todayCount, 'venda', 'vendas')}.</p>
        </section>
        <DayBars days={t.days} />
      </div>

      <div className="hub-queue">
        {queues.map((q) => (
          <Link key={q.label} href={q.href} className={q.n ? 'on' : ''}><b>{q.n}</b><span>{q.label}<small>{q.sub}</small></span></Link>
        ))}
      </div>

      <div className="spread hub-bar">
        <h2>Resultado</h2>
        <Seg as="nav" aria-label="Período">
          {ADMIN_PERIODS.map((p) => <Link key={p.id} href={`${HUB}?periodo=${p.id}`} className={p.id === period ? 'on' : ''} scroll={false}>{p.label}</Link>)}
        </Seg>
      </div>
      <dl className="hub-nums">
        <div><dt>Vendido pelos sellers</dt><dd>{formatBRL(o.period.billedCents)}</dd><small>{many(o.period.billedCount, 'venda paga', 'vendas pagas')}</small></div>
        <div className="gold"><dt>Ganho da Athenys</dt><dd>{formatBRL(o.period.platformCents)}</dd><small>Pix {formatBRL(o.period.pixFeesCents)} · saque {formatBRL(o.period.withdrawalFeesCents)}</small></div>
        <div><dt>Conversão do Pix</dt><dd>{t.conversion === null ? 'Sem dados' : pct(t.conversion)}</dd><small>Pagos entre os gerados</small></div>
        <div><dt>Saldo dos sellers</dt><dd>{formatBRL(t.owedCents)}</dd><small>Dinheiro deles, agora</small></div>
      </dl>

      <div className="hub-cols">
        <section>
          <div className="spread"><h2>Vendas recentes</h2><Link href={`${HUB}/vendas`}>Ver todas</Link></div>
          {recent.length ? recent.map((p) => (
            <Link className="list-item hub-row" key={p.id} href={`${HUB}/sellers/${p.merchant_id}`}>
              <span><b>{p.brand_name}</b><small>{p.customer_name} · {formatDateTime(p.created_at)}</small></span>
              <span className="right"><b>{formatBRL(p.amount_cents)}</b><PaymentBadge status={p.status} /></span>
            </Link>
          )) : <Empty>Nenhuma venda ainda.</Empty>}
        </section>
        <section>
          <div className="spread"><h2>Adquirentes</h2><Link href={`${HUB}/configuracoes`}>Ligar ou desligar</Link></div>
          {routes.length ? routes.map((r) => {
            const s = t.acquirers.find((a) => a.provider === r.provider);
            return (
              <div className="list-item hub-row" key={r.id}>
                <span><b>{r.label} · {r.institution}</b><small>{r.on ? (r.isDefault ? 'Ligada, padrão' : 'Ligada') : 'Desligada'} · {s?.total ? `${s.paid} de ${s.total} pagos` : 'sem Pix no período'}</small></span>
                <span className="right"><b>{formatBRL(s?.cents ?? 0)}</b><small>{s?.total ? `${pct(s.paid / s.total)} de conversão` : ''}</small></span>
              </div>
            );
          }) : <Empty>Nenhuma adquirente configurada.</Empty>}
        </section>
      </div>
    </div>
  );
}
