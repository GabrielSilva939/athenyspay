import Link from 'next/link';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { ADMIN_PERIODS, getAdminOverview, getHubTotals, getHubVolume, parsePeriod, pendingWithdrawals } from '@/lib/domain/admin-metrics';
import { HUB } from '@/lib/domain/hub';
import { acquirerHealth } from '@/lib/domain/pix-route';
import { HubAcquirers } from '@/components/hub-acquirers';
import { VolumeChart } from '@/components/hub-chart';
import { Seg } from '@/components/seg';
import { Empty, Flash, PaymentBadge } from '@/components/ui';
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

export default async function HubHome({ searchParams }: { searchParams: Promise<{ periodo?: string; ok?: string; erro?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const period = parsePeriod(sp.periodo);
  const [o, t, v, waiting, acquirers, recent] = await Promise.all([
    getAdminOverview(period),
    getHubTotals(),
    getHubVolume(period),
    pendingWithdrawals(),
    acquirerHealth(),
    db().all<PaymentRow & { brand_name: string }>(
      `SELECT p.*, m.brand_name FROM payments p JOIN merchants m ON m.id = p.merchant_id ORDER BY p.created_at DESC LIMIT 5`,
    ),
  ]);
  const openCount = o.withdrawalsPending.count + o.withdrawalsApproved.count;
  const more = openCount - waiting.length;
  // Os saques já estão listados um a um; aqui só o que passou do limite da lista, e as outras filas.
  const queues = [
    { href: `${HUB}/saques`, n: more, label: many(more, 'outro saque', 'outros saques'), go: 'Ver todos' },
    { href: `${HUB}/sellers?status=under_review`, n: o.sellers.pendingReview, label: many(o.sellers.pendingReview, 'cadastro para aprovar', 'cadastros para aprovar'), go: 'Analisar' },
    { href: `${HUB}/suporte`, n: t.tickets, label: many(t.tickets, 'mensagem sem resposta', 'mensagens sem resposta'), go: 'Responder' },
  ].filter((q) => q.n > 0);
  const steps = [
    { label: 'Abriram o checkout', n: v.funnel.visits },
    { label: 'Geraram o Pix', n: v.funnel.created },
    { label: 'Pagaram', n: v.funnel.paid },
  ];
  const widest = Math.max(1, ...steps.map((s) => s.n));

  return (
    <div className="hub">
      <Flash ok={sp.ok} erro={sp.erro} />
      <div className="hub-top">
        <section>
          <h1>Vendas no total</h1>
          <p className="hub-big">{formatBRL(t.soldCents)}</p>
          <dl className="hub-side">
            <div><dt>Hoje</dt><dd>{formatBRL(t.todayCents)} <Delta now={t.todayCents} before={t.yesterdayCents} than="em relação a ontem, até esta hora" /></dd></div>
            <div><dt>Vendas pagas</dt><dd>{t.soldCount.toLocaleString('pt-BR')}</dd></div>
            <div><dt>Saldo dos sellers</dt><dd>{formatBRL(t.owedCents)}</dd></div>
          </dl>
        </section>
        <section className="hub-ask">
          <h2>Esperando você</h2>
          {/* <a> comum: a navegação do Next não aciona o :target que destaca o pedido. */}
          {waiting.map((w) => (
            <a key={w.id} href={`${HUB}/saques#${w.id}`}>
              <span><b>Saque de {w.brand_name}</b><small>{w.status === 'requested' ? 'Pediu' : 'Aprovado, falta enviar o Pix · pediu'} {ago(w.created_at)}</small></span>
              <strong>{formatBRL(w.amount_cents)}</strong>
              <em>{w.status === 'requested' ? 'Aprovar' : 'Pagar'}</em>
            </a>
          ))}
          {queues.map((q) => <Link key={q.href} href={q.href}><span><b>{q.label}</b></span><strong /><em>{q.go}</em></Link>)}
          {waiting.length || queues.length ? null : <p>Nada agora. Saque, cadastro ou mensagem nova aparece aqui e em um aviso na tela.</p>}
        </section>
      </div>

      <section className="hub-block">
        <h2>Adquirentes</h2>
        <HubAcquirers list={acquirers} from="inicio" />
      </section>

      <section className="hub-block">
        <div className="spread hub-bar">
          <h2>Volume de transações</h2>
          <Seg as="nav" aria-label="Período">
            {ADMIN_PERIODS.map((p) => <Link key={p.id} href={`${HUB}?periodo=${p.id}`} className={p.id === period ? 'on' : ''} scroll={false}>{p.label}</Link>)}
          </Seg>
        </div>
        <VolumeChart buckets={v.buckets} />
        <dl className="hub-nums">
          <div><dt>Pix gerados</dt><dd>{formatBRL(v.created.cents)}</dd><small>{many(v.created.count, 'cobrança', 'cobranças')} <Delta now={v.created.cents} before={v.previousCents} than="em relação ao período anterior" /></small></div>
          <div><dt>Pagos</dt><dd>{formatBRL(v.paid.cents)}</dd><small>{v.paid.count.toLocaleString('pt-BR')}{v.created.count ? ` · ${pct(v.paid.count / v.created.count)} dos gerados` : ''}</small></div>
          <div className="gold"><dt>Ganho da Athenys</dt><dd>{formatBRL(o.period.platformCents)}</dd><small>Taxas de Pix e de saque</small></div>
          <div><dt>Ticket médio</dt><dd>{formatBRL(o.period.billedCount ? Math.round(o.period.billedCents / o.period.billedCount) : 0)}</dd><small>Por venda paga</small></div>
        </dl>
        <p className="small"><Link href={`${HUB}/relatorios`}>Ver vencidos, reembolsos e quem mais vendeu</Link></p>
      </section>

      <div className="hub-cols hub-block">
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
          <p className="small">Só os checkouts abertos por link, no período escolhido acima.</p>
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
      </div>
    </div>
  );
}
