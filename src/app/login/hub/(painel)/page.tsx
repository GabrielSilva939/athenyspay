import Link from 'next/link';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { ADMIN_PERIODS, getAdminOverview, getHubTotals, getHubVolume, parsePeriod, pendingWithdrawals } from '@/lib/domain/admin-metrics';
import { beltSellers, gainTotals, getBoardSeries, getTopProducts, getTopSellers, salesByHour, waitingMessages } from '@/lib/domain/hub-board';
import { HUB } from '@/lib/domain/hub';
import { acquirerHealth } from '@/lib/domain/pix-route';
import { HubAcquirersPill } from '@/components/hub-acquirers';
import { HubBelt } from '@/components/hub-belt';
import { HubFlow } from '@/components/hub-flow';
import { Seg } from '@/components/seg';
import { Empty, Flash, PaymentBadge } from '@/components/ui';
import { formatBRL, formatDateTime } from '@/lib/util';
import type { PaymentRow } from '@/lib/types';

export const dynamic = 'force-dynamic';

const pct = (n: number) => `${(n * 100).toFixed(1).replace('.', ',').replace(',0', '')}%`;
const many = (n: number, one: string, other: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : other}`;

function ago(iso: string): string {
  const min = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60_000));
  if (min < 60) return `há ${Math.max(1, min)} min`;
  return min < 1440 ? `há ${Math.floor(min / 60)} h` : `há ${many(Math.floor(min / 1440), 'dia', 'dias')}`;
}

/** Diferença para o período anterior. Sem base para comparar, diz que é novo ou não mostra nada. */
function Delta({ now, before, than }: { now: number; before: number | null; than?: string }) {
  if (before === null) return null;
  if (!before) return now && !than ? <span className="hub-delta up">Começou agora</span> : null;
  const d = now / before - 1;
  return <span className={`hub-delta ${d >= 0 ? 'up' : 'down'}`}>{d >= 0 ? '+' : '−'}{Math.abs(d * 100).toFixed(0)}%{than ? <> <i>{than}</i></> : null}</span>;
}

/** Desenho pequeno da tendência das vendas de um seller. */
function Trend({ values }: { values: number[] }) {
  const max = Math.max(1, ...values);
  return <span className="hb-trend" aria-hidden="true">{values.map((v, i) => <i key={i} style={{ height: v ? `max(3px, ${(v / max) * 100}%)` : '1px' }} />)}</span>;
}

const Face = ({ name, src }: { name: string; src?: string | null }) => <span className="hb-face" aria-hidden="true">{src ? <img src={src} alt="" /> : name.trim().slice(0, 1).toUpperCase()}</span>;

export default async function HubHome({ searchParams }: { searchParams: Promise<{ periodo?: string; ok?: string; erro?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const period = parsePeriod(sp.periodo);
  const [o, t, v, g, series, sellers, products, hours, waiting, messages, acquirers, clients, recent] = await Promise.all([
    getAdminOverview(period),
    getHubTotals(),
    getHubVolume(period),
    gainTotals(),
    getBoardSeries(period),
    getTopSellers(period),
    getTopProducts(period),
    salesByHour(period),
    pendingWithdrawals(4),
    waitingMessages(4),
    acquirerHealth(),
    beltSellers(),
    db().all<PaymentRow & { brand_name: string }>(
      `SELECT p.*, m.brand_name FROM payments p JOIN merchants m ON m.id = p.merchant_id ORDER BY p.created_at DESC LIMIT 6`,
    ),
  ]);
  const inPeriod = period === 'hoje' ? 'hoje' : period === 'tudo' ? 'desde o começo' : `em ${period} dias`;
  const than = period === 'hoje' ? 'que ontem até esta hora' : period === 'tudo' ? null : `que nos ${period} dias anteriores`;
  const openCount = o.withdrawalsPending.count + o.withdrawalsApproved.count;
  const s = series.now;
  const steps = [
    { label: 'Abriram o checkout', n: v.funnel.visits },
    { label: 'Geraram o Pix', n: v.funnel.created },
    { label: 'Pagaram', n: v.funnel.paid },
  ];
  const widest = Math.max(1, ...steps.map((x) => x.n));
  const busiest = Math.max(...hours.map((h) => h.count));
  const peak = hours.find((h) => h.count === busiest && busiest > 0);
  const best = Math.max(1, ...products.map((p) => p.sold));

  // Fica na coluna que tem mais espaço livre.
  const funnel = (
    <>
      <h2 className="hb-gap">Do clique ao pagamento</h2>
      <ol className="hub-fun">
        {steps.map((x, i) => (
          <li key={x.label}>
            <span>{x.label}<b>{x.n.toLocaleString('pt-BR')}</b></span>
            <i style={{ width: `${(x.n / widest) * 100}%` }} />
            {i && steps[i - 1].n >= x.n && steps[i - 1].n ? <small>{pct(x.n / steps[i - 1].n)} da etapa anterior</small> : null}
          </li>
        ))}
      </ol>
      <p className="small">Só os checkouts abertos por link, no período escolhido.</p>
    </>
  );

  return (
    <div className="hub hb">
      <Flash ok={sp.ok} erro={sp.erro} />
      <header className="hb-hero">
        <div>
          <h1>Vendas no total</h1>
          <p className="hb-big">{formatBRL(t.soldCents)}</p>
          <p className="hb-line"><b>{formatBRL(t.todayCents)}</b> hoje <Delta now={t.todayCents} before={t.yesterdayCents} than="que ontem até esta hora" /></p>
          <p className="hb-line">{many(t.soldCount, 'venda paga', 'vendas pagas')} desde o começo</p>
        </div>
        <div className="gold">
          <h2>A Athenys ganhou</h2>
          <p className="hb-big">{formatBRL(g.all)}</p>
          <p className="hb-line"><b>{formatBRL(g.today)}</b> hoje</p>
          <p className="hb-line">{t.soldCents ? `${pct(g.all / t.soldCents)} de tudo que foi vendido` : 'Taxas de Pix e de saque'}</p>
        </div>
        <HubAcquirersPill list={acquirers} />
      </header>

      <HubFlow series={series} than={than}>
        <Seg as="nav" aria-label="Período">
          {ADMIN_PERIODS.map((p) => <Link key={p.id} href={`${HUB}?periodo=${p.id}`} className={p.id === period ? 'on' : ''} scroll={false}>{p.label}</Link>)}
        </Seg>
      </HubFlow>

      <HubBelt sellers={clients} ago={ago} />

      <dl className="hb-kpis">
        <div><dt>Conversão</dt><dd>{v.created.count ? pct(v.paid.count / v.created.count) : 'Sem dados'}</dd><small>{v.paid.count.toLocaleString('pt-BR')} de {many(v.created.count, 'Pix pago', 'Pix pagos')}</small></div>
        <div><dt>Ticket médio</dt><dd>{formatBRL(s.salesCount ? Math.round(s.sales / s.salesCount) : 0)}</dd><small>por venda paga</small></div>
        <div><dt>Esperando pagamento</dt><dd>{formatBRL(v.waiting.cents)}</dd><small>{many(v.waiting.count, 'Pix aberto', 'Pix abertos')}</small></div>
        <div><dt>Venceu sem pagar</dt><dd>{formatBRL(v.expired.cents)}</dd><small>{many(v.expired.count, 'Pix', 'Pix')}{v.refunded.count ? ` · ${many(v.refunded.count, 'reembolso', 'reembolsos')}` : ''}</small></div>
        <div><dt>Saldo dos sellers</dt><dd>{formatBRL(t.owedCents)}</dd><small>guardado agora</small></div>
        <div><dt>Sellers vendendo</dt><dd>{g.sellersSelling} <i>de {g.sellersActive}</i></dd><small>nos últimos 30 dias</small></div>
      </dl>

      <div className="hb-two">
        <section className="hub-ask">
          <div className="spread"><h2>Pediram saque{openCount ? <span className="nav-n">{openCount}</span> : null}</h2>{openCount ? <Link href={`${HUB}/saques`}>Ver todos, {formatBRL(o.withdrawalsPending.cents + o.withdrawalsApproved.cents)}</Link> : null}</div>
          {/* <a> comum: a navegação do Next não aciona o :target que destaca o pedido. */}
          {waiting.map((w) => (
            <a key={w.id} href={`${HUB}/saques#${w.id}`}>
              <Face name={w.brand_name} />
              <span><b>{w.brand_name}</b><small>{w.status === 'requested' ? 'Pediu' : 'Aprovado, falta enviar o Pix · pediu'} {ago(w.created_at)}</small></span>
              <strong>{formatBRL(w.amount_cents)}</strong>
              <em>{w.status === 'requested' ? 'Aprovar' : 'Pagar'}</em>
            </a>
          ))}
          {waiting.length ? null : <p>Nenhum pedido agora. O próximo aparece aqui e em um aviso na tela.</p>}
        </section>
        <section className="hub-ask hb-msgs">
          <div className="spread"><h2>Mandaram mensagem{t.tickets ? <span className="nav-n">{t.tickets}</span> : null}</h2><Link href={`${HUB}/suporte`}>Abrir suporte</Link></div>
          {messages.map((m) => (
            <Link key={m.id} href={`${HUB}/suporte?id=${m.id}`}>
              <Face name={m.seller} />
              <span><b>{m.seller}</b> <small>{m.topic} · {ago(m.at)}</small><q>{m.body}</q></span>
              <em>Responder</em>
            </Link>
          ))}
          {messages.length ? null : <p>Nenhuma mensagem sem resposta.</p>}
        </section>
      </div>
      {o.sellers.pendingReview ? <p className="hb-note"><b>{many(o.sellers.pendingReview, 'cadastro espera', 'cadastros esperam')}</b> a sua aprovação. <Link href={`${HUB}/sellers?status=under_review`}>Analisar</Link></p> : null}

      <section className="hub-block">
        <div className="spread"><h2>Quem mais vende {inPeriod}</h2><Link href={`${HUB}/sellers`}>Ver todos os sellers</Link></div>
        {sellers.length ? (
          <div className="table-wrap">
            <table className="hub-table hb-table">
              <thead><tr><th>Seller</th><th>Tendência</th><th className="right">Vendeu</th><th className="right">Conversão</th><th className="right">Saldo</th><th className="right">Rendeu para a Athenys</th></tr></thead>
              <tbody>
                {sellers.map((x, i) => (
                  <tr key={x.id}>
                    <td><Link href={`${HUB}/sellers/${x.id}`} className="hb-who"><span className="hb-rank">{i + 1}</span><Face name={x.name} /><span><b>{x.name}</b><small>{x.product ? `Mais vendido: ${x.product}` : 'Vende pela API ou por cobrança'}</small></span></Link></td>
                    <td><Trend values={x.trend} /></td>
                    <td className="right" data-l="Vendeu"><b>{formatBRL(x.sold)}</b><small>{many(x.count, 'venda', 'vendas')} <Delta now={x.sold} before={x.before} /></small></td>
                    <td className="right" data-l="Conversão">{x.created ? pct(Math.min(1, x.count / x.created)) : 'Sem dados'}</td>
                    <td className="right" data-l="Saldo">{formatBRL(x.balance)}</td>
                    <td className="right gold" data-l="Rendeu para a Athenys"><b>{formatBRL(x.gain)}</b><small>taxa de {pct(x.feeBps / 10_000)}{x.feeFixed ? ` + ${formatBRL(x.feeFixed)}` : ''}</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>Nenhuma venda paga neste período.</Empty>}
      </section>

      <div className="hb-two hub-block">
        <section>
          <h2>Produtos que mais vendem</h2>
          {products.length ? products.map((p) => (
            <Link key={p.id} href={`${HUB}/sellers/${p.sellerId}`} className="hb-prod">
              <Face name={p.name} src={p.image} />
              <span><b>{p.name}</b><small>{p.seller} · {many(p.count, 'venda', 'vendas')}{p.created ? `, ${pct(Math.min(1, p.count / p.created))} de conversão` : ''}</small><i style={{ width: `${(p.sold / best) * 100}%` }} /></span>
              <span className="right"><b>{formatBRL(p.sold)}</b><small>{formatBRL(p.gain)} para a Athenys</small><Delta now={p.sold} before={p.before} /></span>
            </Link>
          )) : <Empty>Nenhum produto vendido neste período.</Empty>}
          {products.length < 3 ? funnel : null}
        </section>
        <section>
          <h2>Horários que mais vendem</h2>
          <p className="small">{peak ? `O melhor é das ${peak.hour}h às ${peak.hour + 1}h, com ${many(peak.count, 'venda', 'vendas')}.` : 'Aparece com a primeira venda do período.'}</p>
          {peak ? (
            <>
              <div className="hb-hours">
                {hours.map((h) => (
                  <span key={h.hour} tabIndex={0} className={`${h === peak ? 'peak' : ''}${h.hour > 15 ? ' r' : ''}`} aria-label={`${h.hour}h: ${many(h.count, 'venda', 'vendas')}, ${formatBRL(h.cents)}`}>
                    <i style={{ height: h.count ? `max(3px, ${(h.count / busiest) * 100}%)` : '1px' }} />
                    <em aria-hidden="true">{h.hour}h às {h.hour + 1}h<b>{many(h.count, 'venda', 'vendas')}</b>{formatBRL(h.cents)}</em>
                  </span>
                ))}
              </div>
              <p className="hb-x" aria-hidden="true">{hours.map((h) => <span key={h.hour}>{h.hour % 4 === 0 ? `${h.hour}h` : ''}</span>)}</p>
            </>
          ) : null}
          {products.length < 3 ? null : funnel}
        </section>
      </div>

      <section className="hub-block">
        <div className="spread"><h2>Últimas transações</h2><Link href={`${HUB}/vendas`}>Ver todas</Link></div>
        <div className="hb-last">
          {recent.length ? recent.map((p) => (
            <Link className="list-item hub-row" key={p.id} href={`${HUB}/vendas?q=${p.id}`}>
              <span><b>{p.brand_name}</b><small>{p.customer_name} · {formatDateTime(p.created_at)}</small></span>
              <span className="right"><b>{formatBRL(p.amount_cents)}</b><PaymentBadge status={p.status} /></span>
            </Link>
          )) : <Empty>Nenhuma venda ainda.</Empty>}
        </div>
      </section>
    </div>
  );
}
