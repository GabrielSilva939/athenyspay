import Link from 'next/link';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { ADMIN_PERIODS, getAdminOverview, getHubTotals, getHubVolume, parsePeriod, pendingWithdrawals } from '@/lib/domain/admin-metrics';
import { HUB } from '@/lib/domain/hub';
import { platformPixRoutes } from '@/lib/domain/pix-route';
import { VolumeChart } from '@/components/hub-chart';
import { Seg } from '@/components/seg';
import { Empty, PaymentBadge } from '@/components/ui';
import { formatBRL, formatDateTime } from '@/lib/util';
import type { PaymentRow } from '@/lib/types';

export const dynamic = 'force-dynamic';

const pct = (n: number) => `${(n * 100).toFixed(1).replace('.', ',')}%`;
const many = (n: number, one: string, other: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : other}`;

function ago(iso: string): string {
  const min = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60_000));
  if (min < 60) return `há ${Math.max(1, min)} min`;
  return min < 1440 ? `há ${Math.floor(min / 60)} h` : `há ${many(Math.floor(min / 1440), 'dia', 'dias')}`;
}

/** Diferença para o período anterior. Sem base para comparar, não mostra nada. */
function Delta({ now, before, than }: { now: number; before: number | null; than: string }) {
  if (!before) return null;
  const d = now / before - 1;
  return <span className={`hub-delta ${d >= 0 ? 'up' : 'down'}`}>{d >= 0 ? '+' : '−'}{Math.abs(d * 100).toFixed(0)}% <i>{than}</i></span>;
}

export default async function HubHome({ searchParams }: { searchParams: Promise<{ periodo?: string }> }) {
  await requireAdmin();
  const period = parsePeriod((await searchParams).periodo);
  const [o, t, v, waiting, routes, recent] = await Promise.all([
    getAdminOverview(period),
    getHubTotals(period),
    getHubVolume(period),
    pendingWithdrawals(),
    platformPixRoutes(),
    db().all<PaymentRow & { brand_name: string }>(
      `SELECT p.*, m.brand_name FROM payments p JOIN merchants m ON m.id = p.merchant_id ORDER BY p.created_at DESC LIMIT 8`,
    ),
  ]);
  const openCount = o.withdrawalsPending.count + o.withdrawalsApproved.count;
  const queues = [
    { href: `${HUB}/sellers?status=under_review`, n: o.sellers.pendingReview, label: 'Cadastros para aprovar', sub: `${many(o.sellers.active, 'seller ativo', 'sellers ativos')} de ${o.sellers.total}` },
    { href: `${HUB}/saques`, n: openCount, label: 'Saques em aberto', sub: formatBRL(o.withdrawalsPending.cents + o.withdrawalsApproved.cents) },
    { href: `${HUB}/suporte`, n: t.tickets, label: 'Mensagens sem resposta', sub: 'Suporte dos sellers' },
  ];
  const share = (n: number) => (v.created.count ? `${pct(n / v.created.count)} dos gerados` : '');
  const steps = [
    { label: 'Abriram o checkout', n: v.funnel.visits },
    { label: 'Geraram o Pix', n: v.funnel.created },
    { label: 'Pagaram', n: v.funnel.paid },
  ];
  const widest = Math.max(1, ...steps.map((s) => s.n));

  return (
    <div className="hub">
      <div className="hub-top">
        <section>
          <h1>Vendas no total</h1>
          <p className="hub-big">{formatBRL(t.soldCents)}</p>
          <p>{many(t.soldCount, 'venda paga', 'vendas pagas')} desde o começo.</p>
          <p>Hoje: <b>{formatBRL(t.todayCents)}</b> em {many(t.todayCount, 'venda', 'vendas')} <Delta now={t.todayCents} before={t.yesterdayCents} than="em relação a ontem, até esta hora" /></p>
        </section>
        <section className="hub-ask">
          <div className="spread"><h2>Saques esperando você</h2>{openCount > waiting.length ? <Link href={`${HUB}/saques`}>Ver os {openCount}</Link> : null}</div>
          {/* <a> comum: a navegação do Next não aciona o :target que destaca o pedido. */}
          {waiting.length ? waiting.map((w) => (
            <a key={w.id} href={`${HUB}/saques#${w.id}`}>
              <span><b>{w.brand_name}</b><small>{w.status === 'requested' ? 'Pediu' : 'Aprovado, falta enviar o Pix · pediu'} {ago(w.created_at)}</small></span>
              <strong>{formatBRL(w.amount_cents)}</strong>
              <em>{w.status === 'requested' ? 'Aprovar' : 'Pagar'}</em>
            </a>
          )) : <p>Nenhum pedido agora. Quando um seller pedir, ele aparece aqui e em um aviso na tela.</p>}
        </section>
      </div>

      <div className="hub-queue">
        {queues.map((q) => (
          <Link key={q.label} href={q.href} className={q.n ? 'on' : ''}><b>{q.n}</b><span>{q.label}<small>{q.sub}</small></span></Link>
        ))}
      </div>

      <div className="spread hub-bar">
        <h2>Volume de transações</h2>
        <Seg as="nav" aria-label="Período">
          {ADMIN_PERIODS.map((p) => <Link key={p.id} href={`${HUB}?periodo=${p.id}`} className={p.id === period ? 'on' : ''} scroll={false}>{p.label}</Link>)}
        </Seg>
      </div>
      <VolumeChart buckets={v.buckets} />
      <dl className="hub-nums">
        <div><dt>Pix gerados</dt><dd>{formatBRL(v.created.cents)}</dd><small>{many(v.created.count, 'cobrança', 'cobranças')} <Delta now={v.created.cents} before={v.previousCents} than="em relação ao período anterior" /></small></div>
        <div className="gold"><dt>Pagos</dt><dd>{formatBRL(v.paid.cents)}</dd><small>{v.paid.count.toLocaleString('pt-BR')} · {share(v.paid.count)}</small></div>
        <div><dt>Esperando pagamento</dt><dd>{formatBRL(v.waiting.cents)}</dd><small>{v.waiting.count.toLocaleString('pt-BR')} no prazo</small></div>
        <div><dt>Vencidos</dt><dd>{formatBRL(v.expired.cents)}</dd><small>{v.expired.count.toLocaleString('pt-BR')} · {share(v.expired.count)}</small></div>
        <div><dt>Reembolsados</dt><dd>{formatBRL(v.refunded.cents)}</dd><small>{v.refunded.count.toLocaleString('pt-BR')} · {share(v.refunded.count)}</small></div>
      </dl>

      <h2 className="hub-h">Resultado do período</h2>
      <dl className="hub-nums">
        <div className="gold"><dt>Ganho da Athenys</dt><dd>{formatBRL(o.period.platformCents)}</dd><small>Pix {formatBRL(o.period.pixFeesCents)} · saque {formatBRL(o.period.withdrawalFeesCents)}</small></div>
        <div><dt>Ticket médio</dt><dd>{formatBRL(o.period.billedCount ? Math.round(o.period.billedCents / o.period.billedCount) : 0)}</dd><small>{many(o.period.billedCount, 'venda paga', 'vendas pagas')}</small></div>
        <div><dt>Conversão do Pix</dt><dd>{t.conversion === null ? 'Sem dados' : pct(t.conversion)}</dd><small>Pagos entre os que já encerraram</small></div>
        <div><dt>Saldo dos sellers</dt><dd>{formatBRL(t.owedCents)}</dd><small>Dinheiro deles, agora</small></div>
      </dl>

      <div className="hub-cols">
        <section>
          <h2>Do clique ao pagamento</h2>
          <ol className="hub-fun">
            {steps.map((s, i) => (
              <li key={s.label}>
                <span>{s.label}<b>{s.n.toLocaleString('pt-BR')}</b></span>
                <i style={{ width: `${(s.n / widest) * 100}%` }} />
                {i && steps[i - 1].n >= s.n && steps[i - 1].n ? <small>{pct(s.n / steps[i - 1].n)} da etapa anterior</small> : null}
              </li>
            ))}
          </ol>
          <p className="small">Só os checkouts abertos por link. Conta uma visita por pessoa a cada 30 minutos.</p>
        </section>
        <section>
          <h2>Quem mais vendeu</h2>
          {v.sellers.length ? v.sellers.map((s, i) => (
            <Link className="list-item hub-row hub-rank" key={s.id} href={`${HUB}/sellers/${s.id}`}>
              <span><i>{i + 1}</i><b>{s.name}</b><small>{many(s.count, 'venda', 'vendas')} · {pct(s.cents / v.paid.cents)} do volume pago</small></span>
              <span className="right"><b>{formatBRL(s.cents)}</b></span>
            </Link>
          )) : <Empty>Nenhuma venda neste período.</Empty>}
        </section>
        <section>
          <div className="spread"><h2>Transações recentes</h2><Link href={`${HUB}/vendas`}>Ver todas</Link></div>
          {recent.length ? recent.map((p) => (
            <Link className="list-item hub-row" key={p.id} href={`${HUB}/vendas?q=${p.id}`}>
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
