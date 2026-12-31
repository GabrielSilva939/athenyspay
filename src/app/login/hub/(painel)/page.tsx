import Link from 'next/link';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { ADMIN_PERIODS, getAdminOverview, getHubTotals, getHubVolume, parsePeriod, pendingWithdrawals } from '@/lib/domain/admin-metrics';
import { gainTotals, getBoardSeries, getTopProducts, getTopSellers, salesByHour, waitingMessages } from '@/lib/domain/hub-board';
import { buyerSources, findLeaks, getNumbers, productRates, salesByWeekday, sellerGaps, topSellersNow, type Leak, type Slice } from '@/lib/domain/hub-data';
import { HUB } from '@/lib/domain/hub';
import { acquirerHealth } from '@/lib/domain/pix-route';
import { HubAcquirerCards } from '@/components/hub-acquirers';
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

const WEEK = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

function duration(s: number | null): string {
  if (s === null) return 'Sem vendas';
  if (s < 60) return `${Math.round(s)} s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** Colunas simples de vendas por hora ou por dia, com a maior em destaque e o detalhe no mouse. */
function Bars({ items }: { items: { key: number; tick: string; title: string; count: number; cents: number }[] }) {
  const max = Math.max(...items.map((i) => i.count));
  const top = items.findIndex((i) => i.count === max);
  return (
    <>
      <div className={`hb-hours${items.length < 10 ? ' few' : ''}`}>
        {items.map((h, i) => (
          <span key={h.key} tabIndex={0} className={`${i === top ? 'peak' : ''}${i > items.length * 0.6 ? ' r' : ''}`} aria-label={`${h.title}: ${many(h.count, 'venda', 'vendas')}, ${formatBRL(h.cents)}`}>
            <i style={{ height: h.count ? `max(3px, ${(h.count / max) * 100}%)` : '1px' }} />
            <em aria-hidden="true">{h.title}<b>{many(h.count, 'venda', 'vendas')}</b>{formatBRL(h.cents)}</em>
          </span>
        ))}
      </div>
      <p className={`hb-x${items.length < 10 ? ' few' : ''}`} aria-hidden="true">{items.map((h) => <span key={h.key}>{h.tick}</span>)}</p>
    </>
  );
}

type Num = [label: string, value: string, now?: number, before?: number | null, less?: boolean];

/** Um grupo de números: rótulo, valor e a diferença para o período anterior. `less` marca o que é bom quando cai. */
function Nums({ title, rows }: { title: string; rows: Num[] }) {
  return (
    <section>
      <h3>{title}</h3>
      <dl>
        {rows.map(([label, value, now, before, less]) => {
          const d = now !== undefined && before ? Math.round((now / before - 1) * 100) : 0;
          return <div key={label}><dt>{label}</dt><dd>{value}{d ? <i className={(d > 0) !== !!less ? 'up' : 'down'}>{d > 0 ? '+' : '−'}{Math.abs(d)}%</i> : null}</dd></div>;
        })}
      </dl>
    </section>
  );
}

function leakRow(l: Leak): { key: string; href: string; title: string; detail: string; value: string } {
  switch (l.kind) {
    case 'expired': return { key: 'expired', href: `${HUB}/vendas?status=expired`, title: 'Pix que venceram sem pagar', detail: `${l.count.toLocaleString('pt-BR')} de ${many(l.of, 'Pix gerado', 'Pix gerados')}`, value: formatBRL(l.cents) };
    case 'visits': return { key: 'visits', href: `${HUB}/relatorios`, title: 'Abriram o checkout e não geraram o Pix', detail: `${l.lost.toLocaleString('pt-BR')} de ${many(l.of, 'visita', 'visitas')}`, value: pct(l.lost / l.of) };
    case 'acquirer': return { key: l.id, href: `${HUB}/configuracoes`, title: `${l.name} converte abaixo de 40%`, detail: `${many(l.total, 'Pix', 'Pix')} em 30 dias. Desligue até arrumar`, value: pct(l.rate) };
    case 'product': return { key: l.product.id, href: `${HUB}/sellers/${l.product.sellerId}`, title: `${l.product.name} converte ${pct(l.product.rate)}`, detail: `${l.product.seller} · a média dos produtos é ${pct(l.average)}`, value: `${formatBRL(l.product.lostCents)} sem pagar` };
    case 'refunds': return { key: 'refunds', href: `${HUB}/vendas?status=refunded`, title: 'Dinheiro devolvido', detail: many(l.count, 'reembolso', 'reembolsos'), value: formatBRL(l.cents) };
  }
}

function Slices({ rows, head, name }: { rows: Slice[]; head: string; name: (key: string) => string }) {
  return (
    <table className="hb-slices">
      <thead><tr><th>{head}</th><th>Visitas</th><th>Pix pagos</th><th>Vendeu</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.key}><td>{name(r.key)}</td><td>{r.visits.toLocaleString('pt-BR')}</td><td>{r.paid.toLocaleString('pt-BR')}{r.created ? <small>{pct(r.paid / r.created)}</small> : null}</td><td>{formatBRL(r.cents)}</td></tr>)}</tbody>
    </table>
  );
}

const Face = ({ name, src }: { name: string; src?: string | null }) => <span className="hb-face" aria-hidden="true">{src ? <img src={src} alt="" /> : name.trim().slice(0, 1).toUpperCase()}</span>;

export default async function HubHome({ searchParams }: { searchParams: Promise<{ periodo?: string; ok?: string; erro?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const period = parsePeriod(sp.periodo);
  const [o, t, v, g, series, sellers, products, hours, waiting, messages, acquirers, numbers, nowSellers, gaps, rates, from, week, recent] = await Promise.all([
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
    getNumbers(period),
    topSellersNow(),
    sellerGaps(),
    productRates(period),
    buyerSources(period),
    salesByWeekday(period),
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
  const { now: n, before: b } = numbers;
  const peak = [...hours].sort((x, y) => y.count - x.count)[0];
  const bestDay = [...week].sort((x, y) => y.count - x.count)[0];
  const each = (cents: number, count: number) => (count ? Math.round(cents / count) : 0);
  const leaks = findLeaks(n, v.funnel, acquirers, rates).map(leakRow);
  const missing = [
    ...(o.sellers.pendingReview ? [{ key: 'review', href: `${HUB}/sellers?status=under_review`, title: many(o.sellers.pendingReview, 'cadastro espera a sua aprovação', 'cadastros esperam a sua aprovação'), detail: 'Sem aprovar, o seller não consegue sacar', value: 'Analisar' }] : []),
    ...gaps.stopped.map((x) => ({ key: x.id, href: `${HUB}/sellers/${x.id}`, title: `${x.name} parou de vender`, detail: `Última venda ${ago(x.last)}. Antes disso vendeu ${formatBRL(x.cents)}`, value: 'Ver perfil' })),
    ...(gaps.neverSold ? [{ key: 'never', href: `${HUB}/sellers`, title: many(gaps.neverSold, 'seller nunca vendeu', 'sellers nunca venderam'), detail: 'Conta criada, nenhum Pix pago até hoje', value: 'Ver sellers' }] : []),
    ...(o.sellers.incomplete ? [{ key: 'incomplete', href: `${HUB}/sellers?status=incomplete`, title: many(o.sellers.incomplete, 'seller não terminou o cadastro', 'sellers não terminaram o cadastro'), detail: 'Faltam dados ou documentos', value: 'Ver sellers' }] : []),
  ];
  const best = Math.max(1, ...products.map((p) => p.sold));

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
      </header>

      <HubFlow series={series} than={than}>
        <Seg as="nav" aria-label="Período">
          {ADMIN_PERIODS.map((p) => <Link key={p.id} href={`${HUB}?periodo=${p.id}`} className={p.id === period ? 'on' : ''} scroll={false}>{p.label}</Link>)}
        </Seg>
      </HubFlow>

      <HubAcquirerCards list={acquirers} />

      <HubBelt sellers={nowSellers} />

      <section className="hub-block">
        <h2>Todos os números {inPeriod}</h2>
        {than ? <p className="small">A porcentagem ao lado compara com {period === 'hoje' ? 'ontem até esta hora' : `os ${period} dias anteriores`}.</p> : null}
        <div className="hb-nums">
          <Nums title="Vendas" rows={[
            ['Valor vendido', formatBRL(n.paidCents), n.paidCents, b?.paidCents],
            ['Vendas pagas', n.paid.toLocaleString('pt-BR'), n.paid, b?.paid],
            ['Valor médio por venda', formatBRL(each(n.paidCents, n.paid)), each(n.paidCents, n.paid), b ? each(b.paidCents, b.paid) : null],
            ['Maior venda', formatBRL(n.biggest), n.biggest, b?.biggest],
            ['Compradores diferentes', n.buyers.toLocaleString('pt-BR'), n.buyers, b?.buyers],
          ]} />
          <Nums title="Pix" rows={[
            ['Gerados', `${n.created.toLocaleString('pt-BR')}`, n.created, b?.created],
            ['Conversão', n.created ? pct(n.converted / n.created) : 'Sem dados', n.created ? n.converted / n.created : 0, b?.created ? b.converted / b.created : null],
            ['Tempo até pagar', duration(n.seconds), n.seconds ?? undefined, b?.seconds, true],
            ['Esperando pagamento', formatBRL(n.waitingCents)],
            ['Venceram sem pagar', formatBRL(n.expiredCents), n.expiredCents, b?.expiredCents, true],
          ]} />
          <Nums title="Dinheiro" rows={[
            ['Ganho da Athenys', formatBRL(s.gain), s.gain, series.before?.gain],
            ['Ganho por venda', formatBRL(each(n.feeCents, n.paid)), each(n.feeCents, n.paid), b ? each(b.feeCents, b.paid) : null],
            ['Taxa média cobrada', n.paidCents ? pct(n.feeCents / n.paidCents) : 'Sem dados'],
            ['Saques pagos', formatBRL(n.withdrawnCents), n.withdrawnCents, b?.withdrawnCents],
            ['Reembolsos', formatBRL(n.refundedCents), n.refundedCents, b?.refundedCents, true],
          ]} />
          <Nums title="Sellers" rows={[
            ['Cadastros novos', n.newSellers.toLocaleString('pt-BR'), n.newSellers, b?.newSellers],
            ['Fizeram a primeira venda', n.firstSales.toLocaleString('pt-BR'), n.firstSales, b?.firstSales],
            ['Venderam em 30 dias', `${g.sellersSelling} de ${g.sellersActive}`],
            ['Nunca venderam', gaps.neverSold.toLocaleString('pt-BR')],
            ['Saldo guardado agora', formatBRL(t.owedCents)],
          ]} />
        </div>
      </section>

      <div className="hb-two hub-block">
        <section className="hb-find">
          <h2>Onde está perdendo venda</h2>
          {leaks.map((l) => <Link key={l.key} href={l.href}><span><b>{l.title}</b><small>{l.detail}</small></span><strong>{l.value}</strong></Link>)}
          {leaks.length ? null : <p>Nada encontrado {inPeriod}. Aparece aqui o Pix que vence, o checkout abandonado e o produto que converte pouco.</p>}
        </section>
        <section className="hb-find">
          <h2>O que está faltando</h2>
          {missing.map((l) => <Link key={l.key} href={l.href}><span><b>{l.title}</b><small>{l.detail}</small></span><em>{l.value}</em></Link>)}
          {missing.length ? null : <p>Nada pendente. Aparece aqui o seller que parou de vender e o cadastro que espera você.</p>}
        </section>
      </div>

      <div className="hb-two hub-block">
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
        </section>
        <section>
          <h2>Do clique ao pagamento</h2>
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
        </section>
      </div>

      {n.paid ? (
        <div className="hb-two hub-block">
          <section>
            <h2>Horários que mais vendem</h2>
            <p className="small">O melhor é das {peak.hour}h às {peak.hour + 1}h, com {many(peak.count, 'venda', 'vendas')}.</p>
            <Bars items={hours.map((h) => ({ key: h.hour, tick: h.hour % 4 === 0 ? `${h.hour}h` : '', title: `${h.hour}h às ${h.hour + 1}h`, count: h.count, cents: h.cents }))} />
          </section>
          <section>
            <h2>Dias que mais vendem</h2>
            <p className="small">{WEEK[bestDay.day]} é o melhor dia, com {many(bestDay.count, 'venda', 'vendas')}.</p>
            <Bars items={week.map((d) => ({ key: d.day, tick: WEEK[d.day].slice(0, 3), title: WEEK[d.day], count: d.count, cents: d.cents }))} />
          </section>
        </div>
      ) : null}

      {from.sources.length ? (
        <div className="hb-two hub-block">
          <section>
            <h2>De onde vêm os compradores</h2>
            <Slices rows={from.sources} head="Origem" name={(k) => (k ? k[0].toUpperCase() + k.slice(1) : 'Sem origem marcada')} />
          </section>
          <section>
            <h2>Celular ou computador</h2>
            <Slices rows={from.devices} head="Aparelho" name={(k) => (k === 'mobile' ? 'Celular' : k === 'desktop' ? 'Computador' : 'Não identificado')} />
          </section>
        </div>
      ) : null}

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
