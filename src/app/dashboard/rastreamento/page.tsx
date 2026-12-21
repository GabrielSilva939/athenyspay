import Link from 'next/link';
import { requireMerchant } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { listProducts } from '@/lib/domain/products';
import { LEVELS, META_UTM_PARAMS, getCapiConfig, listAdSpend, listCapiEvents, recentTrackedSales, trackingReport, utmLabel, type Level } from '@/lib/domain/tracking';
import { connAccounts, getMetaConn, syncMeta, type AdLevel } from '@/lib/domain/meta-ads';
import { PLATFORMS, adsReport, getTaxBps, summaryReport, type Platform, type ReportFilter } from '@/lib/domain/tracking-report';
import { CopyButton } from '@/components/client-ui';
import { UtmBuilder } from '@/components/utm-builder';
import { AdsTable } from '@/components/ads-table';
import { AutoDate, AutoSelect } from '@/components/auto-submit';
import { Empty, Flash, PageHead } from '@/components/ui';
import { appUrl, formatBRL, formatDateTime, parseDateParam } from '@/lib/util';
import {
  addSpendAction,
  connectMetaAction,
  disconnectMetaAction,
  metaAccountsAction,
  metaBudgetAction,
  metaStatusAction,
  removeSpendAction,
  saveCapiAction,
  setTaxAction,
  syncMetaAction,
} from './actions';

export const dynamic = 'force-dynamic';

const PATH = '/dashboard/rastreamento';
const PERIODS = [
  { id: 'hoje', label: 'Hoje' },
  { id: 'ontem', label: 'Ontem' },
  { id: '7d', label: 'Últimos 7 dias' },
  { id: '30d', label: 'Últimos 30 dias' },
  { id: 'mes', label: 'Este mês' },
  { id: '90d', label: 'Últimos 90 dias' },
  { id: 'custom', label: 'Personalizado' },
] as const;
type PeriodId = (typeof PERIODS)[number]['id'];

const TABS = [
  { id: 'resumo', label: 'Resumo' },
  { id: 'meta', label: 'Meta Ads' },
  { id: 'utms', label: 'UTMs' },
  { id: 'despesas', label: 'Despesas' },
  { id: 'configurar', label: 'Configurações' },
] as const;
type TabId = (typeof TABS)[number]['id'];

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const todayBR = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const shiftDay = (day: string, delta: number) => new Date(Date.parse(`${day}T12:00:00Z`) + delta * 86400_000).toISOString().slice(0, 10);
const pct = (v: number | null) => (v === null ? 'N/A' : `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`);
const num = (v: number | null, d = 2) => (v === null ? 'N/A' : v.toLocaleString('pt-BR', { maximumFractionDigits: d }));

function ago(iso: string | null | undefined): string {
  if (!iso) return 'Nunca atualizado';
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (min < 1) return 'Atualizado agora';
  if (min < 60) return `Atualizado há ${min} minuto${min > 1 ? 's' : ''}`;
  const h = Math.round(min / 60);
  return h < 24 ? `Atualizado há ${h} hora${h > 1 ? 's' : ''}` : `Atualizado em ${formatDateTime(iso)}`;
}

type SP = Record<string, string | undefined>;

export default async function RastreamentoPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { merchant, role } = await requireMerchant();
  const sp = await searchParams;
  const tab: TabId = TABS.find((t) => t.id === sp.aba)?.id ?? 'resumo';

  // Período (como na UTMify: "Data de cadastro").
  const today = todayBR();
  const period: PeriodId = PERIODS.find((p) => p.id === sp.periodo)?.id ?? (DAY.test(sp.de ?? '') ? 'custom' : '7d');
  let fromDay = today;
  let toDay = today;
  if (period === 'ontem') fromDay = toDay = shiftDay(today, -1);
  else if (period === '7d') fromDay = shiftDay(today, -6);
  else if (period === '30d') fromDay = shiftDay(today, -29);
  else if (period === '90d') fromDay = shiftDay(today, -89);
  else if (period === 'mes') fromDay = `${today.slice(0, 8)}01`;
  else if (period === 'custom') {
    fromDay = DAY.test(sp.de ?? '') ? sp.de! : shiftDay(today, -6);
    toDay = DAY.test(sp.ate ?? '') ? sp.ate! : today;
    if (fromDay > toDay) [fromDay, toDay] = [toDay, fromDay];
    if (fromDay < shiftDay(toDay, -365)) fromDay = shiftDay(toDay, -365);
  }
  const syncFrom = fromDay < shiftDay(today, -89) ? shiftDay(today, -89) : fromDay;

  const [products, conn] = await Promise.all([listProducts(merchant.id), getMetaConn(merchant.id)]);
  const accounts = connAccounts(conn);
  const productId = products.find((p) => p.id === sp.produto)?.id ?? '';
  const accountId = accounts.find((a) => a.id === sp.conta)?.id ?? '';
  const platform = (PLATFORMS.find((p) => p.id === sp.plataforma)?.id ?? '') as Platform | '';

  // Atualiza com a Meta sozinho quando os números têm mais de 15 minutos.
  let syncError = conn?.last_error ?? null;
  if (conn && (tab === 'resumo' || tab === 'meta') && (!conn.last_sync_at || Date.now() - Date.parse(conn.last_sync_at) > 15 * 60_000)) {
    const r = await syncMeta(merchant.id, syncFrom, toDay);
    syncError = r.ok ? null : (r.error ?? null);
  }
  const fresh = conn ? await getMetaConn(merchant.id) : undefined;

  const filter: ReportFilter = {
    merchantId: merchant.id,
    fromDay,
    toDay,
    from: parseDateParam(fromDay, 'de', false),
    to: parseDateParam(toDay, 'ate', true),
    productId: productId || undefined,
    accountId: accountId || undefined,
    platform,
  };
  const keep: SP = {
    periodo: period,
    de: period === 'custom' ? fromDay : undefined,
    ate: period === 'custom' ? toDay : undefined,
    produto: productId,
    conta: accountId,
    plataforma: platform,
  };
  const href = (patch: SP) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...keep, ...patch })) if (v) q.set(k, v);
    return `${PATH}?${q.toString()}`;
  };
  const canTraffic = hasPermission(role, 'links.manage');
  const canSettings = hasPermission(role, 'settings.manage');

  const filters = (extra?: React.ReactNode, showPlatform = true) => (
    <form className="utm-filters" action={PATH}>
      <input type="hidden" name="aba" value={tab} />
      {extra}
      <label>
        Data de cadastro
        <AutoSelect name="periodo" defaultValue={period}>
          {PERIODS.map((p) => (
            <option key={p.id} value={p.id}>{p.label}</option>
          ))}
        </AutoSelect>
      </label>
      {period === 'custom' ? (
        <>
          <label>
            De
            <AutoDate name="de" defaultValue={fromDay} />
          </label>
          <label>
            Até
            <AutoDate name="ate" defaultValue={toDay} />
          </label>
        </>
      ) : null}
      <label>
        Conta de Anúncio
        <AutoSelect name="conta" defaultValue={accountId}>
          <option value="">Todas</option>
          {accounts
            .filter((a) => a.selected)
            .map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
        </AutoSelect>
      </label>
      {showPlatform ? (
        <label>
          Plataforma
          <AutoSelect name="plataforma" defaultValue={platform}>
            <option value="">Qualquer</option>
            {PLATFORMS.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </AutoSelect>
        </label>
      ) : null}
      <label>
        Produto
        <AutoSelect name="produto" defaultValue={productId}>
          <option value="">Qualquer</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </AutoSelect>
      </label>
      <button className="btn-sm utm-apply" type="submit">Aplicar</button>
    </form>
  );

  const refresh = (back: string) => (
    <div className="utm-refresh">
      <span className="small muted">{fresh ? ago(fresh.last_sync_at) : 'Meta Ads não conectado'}</span>
      <form action={syncMetaAction}>
        <input type="hidden" name="from" value={syncFrom} />
        <input type="hidden" name="to" value={toDay} />
        <input type="hidden" name="back" value={back} />
        <button className="btn btn-primary btn-sm" type="submit" disabled={!canTraffic}>Atualizar</button>
      </form>
    </div>
  );

  return (
    <>
      <PageHead title="Rastreamento" description="Todas as métricas das suas campanhas num só lugar. Grátis para quem vende na Athenys." />
      <Flash ok={sp.ok} erro={sp.erro} />

      <nav className="utm-tabs">
        {TABS.map((t) => (
          <Link key={t.id} href={t.id === 'despesas' || t.id === 'configurar' ? `${PATH}?aba=${t.id}` : href({ aba: t.id })} className={t.id === tab ? 'on' : ''}>
            {t.label}
          </Link>
        ))}
        <span className="utm-soon">Google Ads <small>Em breve</small></span>
        <span className="utm-soon">TikTok Ads <small>Em breve</small></span>
        <span className="utm-soon">Kwai Ads <small>Em breve</small></span>
      </nav>

      {syncError && (tab === 'resumo' || tab === 'meta') ? (
        <div className="alert-error">
          Meta Ads: {syncError} <Link href={`${PATH}?aba=configurar`}>Ver conexão</Link>
        </div>
      ) : null}
      {!conn && (tab === 'resumo' || tab === 'meta') ? (
        <div className="utm-connect">
          <div>
            <strong>Conecte o Meta Ads para ver gastos, orçamento e status das campanhas.</strong>{' '}
            <span className="small muted">Sem a conexão, as vendas aparecem pelas UTMs e o gasto vem dos lançamentos em Despesas.</span>
          </div>
          <Link className="btn btn-primary btn-sm" href={`${PATH}?aba=configurar`}>Conectar Meta Ads</Link>
        </div>
      ) : null}

      {tab === 'resumo' ? (
        <Resumo filter={filter} filters={filters()} refresh={refresh(href({ aba: 'resumo' }))} />
      ) : tab === 'meta' ? (
        <MetaAds filter={filter} sp={sp} href={href} accounts={accounts} canManage={canTraffic} filters={(extra) => filters(extra, false)} refresh={refresh} />
      ) : tab === 'utms' ? (
        <Utms filter={filter} sp={sp} href={href} filters={filters()} />
      ) : tab === 'despesas' ? (
        <Despesas merchantId={merchant.id} today={today} canTraffic={canTraffic} canSettings={canSettings} />
      ) : (
        <Configurar merchantId={merchant.id} products={products} canManage={canSettings} conn={fresh} accounts={accounts} />
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Resumo                                                              */
/* ------------------------------------------------------------------ */

function Card(props: { label: string; value: string; tone?: 'pos' | 'neg' | 'accent'; info: string; sub?: string; className?: string }) {
  return (
    <div className={`utm-card ${props.className ?? ''}`}>
      <div className="utm-card-head">
        <span className={props.tone === 'pos' ? 'utm-pos' : props.tone === 'neg' ? 'utm-neg' : props.tone === 'accent' ? 'utm-accent' : ''}>{props.label}</span>
        <i title={props.info} aria-label={props.info}>i</i>
      </div>
      <b className={props.tone === 'pos' ? 'utm-pos' : props.tone === 'neg' ? 'utm-neg' : props.tone === 'accent' ? 'utm-accent' : ''}>{props.value}</b>
      {props.sub ? <small>{props.sub}</small> : null}
    </div>
  );
}

const METHOD_LABEL: Record<string, string> = { pix: 'Pix', cartao: 'Cartão', boleto: 'Boleto' };
const DONUT = ['#D9A84E', '#EBD3A0', '#8C6420', '#6f6a60'];

async function Resumo({ filter, filters, refresh }: { filter: ReportFilter; filters: React.ReactNode; refresh: React.ReactNode }) {
  const s = await summaryReport(filter);
  const tone = (v: number | null) => (v === null || v === 0 ? undefined : v > 0 ? 'pos' : 'neg');
  const totalMethods = s.byMethod.reduce((t, m) => t + m.count, 0);
  let acc = 0;
  const stops = s.byMethod.map((m, i) => {
    const start = acc;
    acc += (m.count / Math.max(1, totalMethods)) * 360;
    return `${DONUT[i % DONUT.length]} ${start}deg ${acc}deg`;
  });
  const maxDay = Math.max(1, ...s.byDay.map((d) => Math.max(d.netCents, d.spendCents)));

  return (
    <>
      <div className="utm-panel">
        <div className="utm-panel-head">
          <strong>Resumo</strong>
          {refresh}
        </div>
        {filters}
      </div>

      <div className="utm-grid">
        <Card label="Faturamento Líquido" value={formatBRL(s.netCents)} info="Vendas aprovadas no período, já sem as taxas da Athenys." />
        <Card
          label="Gastos com anúncios"
          value={formatBRL(s.spendCents)}
          info="Gasto do Meta Ads conectado mais os lançamentos manuais em Despesas."
          sub={s.manualSpendCents && s.metaSpendCents ? `Meta ${formatBRL(s.metaSpendCents)} · manual ${formatBRL(s.manualSpendCents)}` : undefined}
        />
        <Card label="ROAS" value={num(s.roas)} tone={s.roas === null ? undefined : s.roas >= 1 ? 'pos' : 'neg'} info="Faturamento líquido ÷ gastos com anúncios." />
        <Card label="Lucro" value={formatBRL(s.profitCents)} tone={tone(s.profitCents)} info="Faturamento líquido − gastos com anúncios − imposto." />

        <div className="utm-card utm-donut-card">
          <div className="utm-card-head">
            <span>Vendas por Pagamento</span>
            <i title="Vendas aprovadas por forma de pagamento." aria-label="Vendas aprovadas por forma de pagamento.">i</i>
          </div>
          <div className="utm-donut" style={{ background: totalMethods ? `conic-gradient(${stops.join(', ')})` : 'var(--panel-2)' }}>
            <div>
              <span>Total</span>
              <b>{totalMethods}</b>
            </div>
          </div>
          <div className="utm-legend">
            {s.byMethod.map((m, i) => (
              <span key={m.method}>
                <em style={{ background: DONUT[i % DONUT.length] }} /> {METHOD_LABEL[m.method] ?? m.method} {pct(m.count / Math.max(1, totalMethods))}
              </span>
            ))}
            <span className="muted">
              <em style={{ background: 'var(--border)' }} /> Cartão e boleto em breve
            </span>
          </div>
        </div>
        <Card label="Vendas Pendentes" value={formatBRL(s.pendingCents)} info="Pix gerados e ainda não pagos." sub={`${s.pendingCount} Pix`} />
        <Card label="ROI" value={pct(s.roi)} tone={tone(s.roi)} info="Lucro ÷ gastos com anúncios." />
        <Card label="Margem de Lucro" value={pct(s.margin)} tone={tone(s.margin)} info="Lucro ÷ faturamento líquido." />
        <Card label="Vendas Reembolsadas" value={formatBRL(s.refundedCents)} info="Valor das vendas do período que foram reembolsadas." />
        <Card label="Reembolso" value={pct(s.refundRate)} info="Vendas reembolsadas ÷ vendas aprovadas." />
        <Card label="ARPU" value={s.arpuCents === null ? 'N/A' : formatBRL(s.arpuCents)} info="Faturamento líquido por cliente (receita média por cliente)." />
        <Card label="Imposto" value={formatBRL(s.taxCents)} info="Imposto sobre o faturamento líquido. Defina a alíquota em Despesas." sub={`${(s.taxBps / 100).toLocaleString('pt-BR')}% do líquido`} />
        <Card label="Chargeback" value={pct(s.chargebackRate)} info="Pix não tem chargeback. Cartão chega em breve." />
        <Card label="Vendas Aprovadas" value={String(s.sales)} info="Quantidade de vendas pagas no período." />
        <Card label="CPA" value={s.cpaCents === null ? 'N/A' : formatBRL(s.cpaCents)} info="Custo por venda: gastos ÷ vendas aprovadas." />
        <Card label="Faturamento Bruto" value={formatBRL(s.grossCents)} info="Valor pago pelos clientes, antes das taxas." />
        <Card label="Taxas Athenys" value={formatBRL(s.feesCents)} info="Taxas da Athenys sobre as vendas aprovadas." />
        <Card label="Inicializações de checkout" value={String(s.ic)} info="Visitas no checkout da Athenys (uma por visitante a cada 30 minutos)." />
        <Card label="Conversão do checkout" value={pct(s.checkoutConversion)} info="Vendas rastreadas ÷ inicializações de checkout." />
        <Card label="Aprovação do Pix" value={pct(s.approvalRate)} info="Pix pagos ÷ Pix gerados." />
        <Card label="Custo do rastreamento" value="R$ 0,00" tone="accent" info="O rastreamento é grátis para quem vende na Athenys." sub="Incluso na Athenys" />
      </div>

      <div className="utm-two">
        <div className="utm-card">
          <div className="utm-card-head">
            <span>Faturamento líquido e gasto por dia</span>
          </div>
          <div className="utm-days" role="img" aria-label="Faturamento e gasto por dia">
            {s.byDay.map((d) => (
              <div key={d.day} title={`${d.day.split('-').reverse().join('/')}: faturamento ${formatBRL(d.netCents)}, gasto ${formatBRL(d.spendCents)}`}>
                <span className="rev" style={{ height: `${(d.netCents / maxDay) * 100}%` }} />
                <span className="spd" style={{ height: `${(d.spendCents / maxDay) * 100}%` }} />
                <small>{s.byDay.length <= 31 ? d.day.slice(8) : ''}</small>
              </div>
            ))}
          </div>
          <div className="utm-legend">
            <span><em style={{ background: 'var(--orange)' }} /> Faturamento líquido</span>
            <span><em style={{ background: '#6f6a60' }} /> Gasto com anúncios</span>
          </div>
        </div>
        <div className="utm-card">
          <div className="utm-card-head">
            <span>Vendas por fonte</span>
          </div>
          {s.bySource.length === 0 ? (
            <p className="small muted">Sem vendas no período.</p>
          ) : (
            <table className="utm-mini">
              <tbody>
                {s.bySource.map((r) => (
                  <tr key={r.platform}>
                    <td>{r.label}</td>
                    <td className="right">
                      {r.sales} venda{r.sales > 1 ? 's' : ''}
                    </td>
                    <td className="right mono">{formatBRL(r.netCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Meta Ads: campanhas, conjuntos e anúncios                           */
/* ------------------------------------------------------------------ */

const listParam = (v: string | undefined) =>
  (v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s && s.length <= 200)
    .slice(0, 50);

async function MetaAds(props: {
  filter: ReportFilter;
  sp: SP;
  href: (p: SP) => string;
  accounts: { id: string; name: string; selected: boolean }[];
  canManage: boolean;
  filters: (extra: React.ReactNode) => React.ReactNode;
  refresh: (back: string) => React.ReactNode;
}) {
  const { sp, href } = props;
  const level: AdLevel = (['campaign', 'adset', 'ad'] as const).find((l) => l === sp.nivel) ?? 'campaign';
  const search = (sp.q ?? '').slice(0, 80);
  const status = sp.status === 'active' || sp.status === 'paused' ? sp.status : '';
  // Seleção: campanhas (selc) filtram os conjuntos; conjuntos (sela) filtram os anúncios.
  // O botão "Ver conjuntos/anúncios" manda a seleção do nível atual em "sel".
  const selc = level === 'campaign' ? listParam(sp.selc) : listParam(level === 'adset' ? (sp.sel ?? sp.selc) : sp.selc);
  const sela = level === 'ad' ? listParam(sp.sel ?? sp.sela) : listParam(sp.sela);
  const parents = level === 'adset' ? selc : level === 'ad' ? sela : [];
  const { rows, total, connected } = await adsReport({ ...props.filter, level, parents, search, status });

  const base: SP = { aba: 'meta', q: search || undefined, status: status || undefined };
  const join = (l: string[]) => l.join(',') || undefined;
  const levelHref = (l: AdLevel, extra: SP = {}) => href({ ...base, nivel: l, ...extra });
  const back = levelHref(level, { selc: join(selc), sela: join(sela) });
  const nextHref = level === 'campaign' ? levelHref('adset') : level === 'adset' ? levelHref('ad', { selc: join(selc) }) : null;
  const managerAct = props.filter.accountId ?? props.accounts.find((a) => a.selected)?.id;

  return (
    <>
      <div className="utm-panel">
        <div className="ads-tabs">
          <Link href={levelHref('campaign', { selc: join(selc) })} className={level === 'campaign' ? 'on' : ''}>
            Campanhas {selc.length ? <span className="ads-chip">{selc.length} selecionada{selc.length > 1 ? 's' : ''}</span> : null}
          </Link>
          <Link href={levelHref('adset', { selc: join(selc), sela: join(sela) })} className={level === 'adset' ? 'on' : ''}>
            Conjuntos{selc.length ? ` para ${selc.length} campanha${selc.length > 1 ? 's' : ''}` : ''}
            {sela.length ? <span className="ads-chip">{sela.length} selecionado{sela.length > 1 ? 's' : ''}</span> : null}
          </Link>
          <Link href={levelHref('ad', { selc: join(selc), sela: join(sela) })} className={level === 'ad' ? 'on' : ''}>
            Anúncios{sela.length ? ` para ${sela.length} conjunto${sela.length > 1 ? 's' : ''}` : ''}
          </Link>
        </div>
        <div className="utm-panel-head">
          <div className="row" style={{ gap: 8 }}>
            {managerAct ? (
              <a
                className="btn-sm"
                href={`https://adsmanager.facebook.com/adsmanager/manage/${level === 'campaign' ? 'campaigns' : level === 'adset' ? 'adsets' : 'ads'}?act=${managerAct.replace('act_', '')}`}
                target="_blank"
                rel="noreferrer"
              >
                Abrir no gerenciador ↗
              </a>
            ) : (
              <span className="small muted">Vendas pelas UTMs da Meta (utm_source=FB)</span>
            )}
          </div>
          {props.refresh(back)}
        </div>
        {props.filters(
          <>
            <input type="hidden" name="nivel" value={level} />
            {selc.length ? <input type="hidden" name="selc" value={selc.join(',')} /> : null}
            {sela.length ? <input type="hidden" name="sela" value={sela.join(',')} /> : null}
            <label>
              Nome {level === 'campaign' ? 'da Campanha' : level === 'adset' ? 'do Conjunto' : 'do Anúncio'}
              <input name="q" defaultValue={search} placeholder="Filtrar por nome" />
            </label>
            <label>
              Status {level === 'campaign' ? 'da Campanha' : level === 'adset' ? 'do Conjunto' : 'do Anúncio'}
              <AutoSelect name="status" defaultValue={status}>
                <option value="">Qualquer</option>
                <option value="active">Ativo</option>
                <option value="paused">Pausado</option>
              </AutoSelect>
            </label>
          </>,
        )}
      </div>

      {rows.length === 0 ? (
        <Empty>
          {connected
            ? 'Nada neste período. Clique em Atualizar para puxar do Meta Ads.'
            : 'Nenhuma venda com UTM da Meta neste período. Coloque os Parâmetros de URL nos anúncios (Configurações) ou conecte o Meta Ads.'}
        </Empty>
      ) : (
        <AdsTable
          key={`${level}:${selc.join(',')}:${sela.join(',')}`}
          level={level}
          rows={rows}
          total={total}
          nextHref={nextHref}
          nextLabel={level === 'campaign' ? 'Ver conjuntos' : 'Ver anúncios'}
          selected={level === 'campaign' ? selc : level === 'adset' ? sela : []}
          canManage={props.canManage && connected}
          statusAction={metaStatusAction}
          budgetAction={metaBudgetAction}
          back={back}
        />
      )}
      <p className="small muted">
        Vendas, faturamento e IC vêm do checkout da Athenys pelas UTMs (o id depois do “|”). Gastos, orçamento, impressões e cliques vêm do Meta Ads.
      </p>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* UTMs                                                                */
/* ------------------------------------------------------------------ */

const UTM_NAMES: Record<Level, string> = { source: 'utm_source', campaign: 'utm_campaign', adset: 'utm_medium', ad: 'utm_content', placement: 'utm_term' };

async function Utms({ filter, sp, href, filters }: { filter: ReportFilter; sp: SP; href: (p: SP) => string; filters: React.ReactNode }) {
  const level: Level = (Object.keys(LEVELS) as Level[]).find((l) => l === sp.nivel) ?? 'source';
  const [{ rows, total }, recent] = await Promise.all([
    trackingReport({ merchantId: filter.merchantId, from: filter.from, to: filter.to, productId: filter.productId ?? null }, level),
    recentTrackedSales(filter.merchantId, 10),
  ]);
  return (
    <>
      <div className="utm-panel">
        <div className="utm-panel-head">
          <strong>Relatório de UTMs</strong>
          <span className="small muted">
            {total.sales} vendas · {formatBRL(total.revenueCents)}
          </span>
        </div>
        {filters}
      </div>
      <div className="utm-levels">
        {(Object.keys(LEVELS) as Level[]).map((l) => (
          <Link key={l} href={href({ aba: 'utms', nivel: l })} className={l === level ? 'on' : ''}>
            {UTM_NAMES[l]}
          </Link>
        ))}
      </div>
      {rows.length === 0 ? (
        <Empty>Nenhuma visita ou venda neste período.</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{UTM_NAMES[level]}</th>
                <th className="right">IC</th>
                <th className="right">Pix gerados</th>
                <th className="right">Vendas</th>
                <th className="right">Conversão</th>
                <th className="right">Faturamento</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key ?? '_'}>
                  <td>
                    <strong>{r.label}</strong>
                    {r.key && r.key.includes('|') ? <div className="mono small muted">ID {r.key.split('|').slice(1).join('|')}</div> : null}
                  </td>
                  <td className="right mono">{r.visits}</td>
                  <td className="right mono">{r.pix}</td>
                  <td className="right mono">{r.sales}</td>
                  <td className="right mono">{r.visits ? pct(Math.min(1, r.sales / r.visits)) : 'N/A'}</td>
                  <td className="right mono">{formatBRL(r.revenueCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="section">
        <h2>Últimas vendas</h2>
        {recent.length === 0 ? (
          <Empty>Nenhuma venda paga ainda.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Quando</th>
                  <th>Cliente</th>
                  <th>utm_source</th>
                  <th>Campanha</th>
                  <th>Anúncio</th>
                  <th className="right">Valor</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((s) => (
                  <tr key={s.id}>
                    <td className="small">{formatDateTime(s.paid_at)}</td>
                    <td>{s.customer_name}</td>
                    <td>{utmLabel(s.utm_source)}</td>
                    <td>{s.utm_campaign ? utmLabel(s.utm_campaign) : 'N/A'}</td>
                    <td>{s.utm_content ? utmLabel(s.utm_content) : 'N/A'}</td>
                    <td className="right mono">{formatBRL(s.amount_cents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Despesas                                                            */
/* ------------------------------------------------------------------ */

async function Despesas({ merchantId, today, canTraffic, canSettings }: { merchantId: string; today: string; canTraffic: boolean; canSettings: boolean }) {
  const [list, taxBps] = await Promise.all([listAdSpend(merchantId, shiftDay(today, -89), today), getTaxBps(merchantId)]);
  const sum = list.reduce((t, s) => t + s.amount_cents, 0);
  return (
    <>
      <div className="utm-panel">
        <div className="utm-panel-head">
          <strong>Imposto</strong>
        </div>
        <form action={setTaxAction} className="utm-inline">
          <label>
            Alíquota sobre o faturamento líquido (%)
            <input name="tax" inputMode="decimal" defaultValue={(taxBps / 100).toString().replace('.', ',')} placeholder="Ex.: 6" />
          </label>
          <button className="btn btn-primary" type="submit" disabled={!canSettings}>Salvar</button>
          <span className="small muted">Simples Nacional, MEI ou o que você paga. Entra no card Imposto e sai do lucro.</span>
        </form>
      </div>

      <div className="utm-panel">
        <div className="utm-panel-head">
          <strong>Gastos manuais com anúncios</strong>
          <span className="small muted">Para Google, TikTok, influenciadores, ou quando o Meta Ads não está conectado</span>
        </div>
        <form action={addSpendAction} className="trk-spend-form">
          <label>
            Dia
            <input type="date" name="day" defaultValue={today} required />
          </label>
          <label>
            Origem (utm_source)
            <input name="source" defaultValue="FB" placeholder="FB" />
          </label>
          <label>
            Campanha (utm_campaign)
            <input name="campaign" placeholder="Ex.: black-friday|120210000000" />
          </label>
          <label>
            Valor gasto
            <input name="amount" inputMode="decimal" placeholder="R$ 0,00" required />
          </label>
          <button className="btn btn-primary" type="submit" disabled={!canTraffic}>Lançar gasto</button>
        </form>
        <p className="small muted" style={{ marginBottom: 0 }}>Com o Meta Ads conectado, não lance aqui o gasto da Meta: ele já entra sozinho.</p>
      </div>

      <div className="section">
        <h2>Lançamentos dos últimos 90 dias · {formatBRL(sum)}</h2>
        {list.length === 0 ? (
          <Empty>Nenhum gasto lançado.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Dia</th>
                  <th>Origem</th>
                  <th>Campanha</th>
                  <th className="right">Valor</th>
                  <th className="right">Ação</th>
                </tr>
              </thead>
              <tbody>
                {list.map((s) => (
                  <tr key={s.id}>
                    <td className="mono small">{s.day.split('-').reverse().join('/')}</td>
                    <td>{s.utm_source || 'N/A'}</td>
                    <td>{s.utm_campaign ? utmLabel(s.utm_campaign) : 'Sem campanha'}</td>
                    <td className="right mono">{formatBRL(s.amount_cents)}</td>
                    <td className="right">
                      {canTraffic ? (
                        <form action={removeSpendAction}>
                          <input type="hidden" name="id" value={s.id} />
                          <button className="btn-sm btn-danger" type="submit">Remover</button>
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
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Configurações                                                       */
/* ------------------------------------------------------------------ */

async function Configurar(props: {
  merchantId: string;
  products: { id: string; name: string; link_id: string }[];
  canManage: boolean;
  conn: Awaited<ReturnType<typeof getMetaConn>>;
  accounts: ReturnType<typeof connAccounts>;
}) {
  const { merchantId, products, canManage, conn, accounts } = props;
  const [capi, events] = await Promise.all([getCapiConfig(merchantId), listCapiEvents(merchantId, 15)]);
  const base = appUrl();
  const script = `<script src="${base}/rastreio.js" async></script>`;
  return (
    <>
      <div className="trk-step">
        <span className="trk-num">1</span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <h2>Conecte o Meta Ads</h2>
          <p className="small muted">
            Assim o gasto, o orçamento e o status das campanhas entram sozinhos, e você liga, pausa e muda o orçamento por aqui. No Gerenciador de Negócios, vá em{' '}
            <b>Configurações do negócio → Usuários do sistema</b>, crie um usuário, dê acesso às contas de anúncio e gere um token com as permissões{' '}
            <code>ads_read</code> e <code>ads_management</code>. Cole o token abaixo.
          </p>
          {conn ? (
            <>
              <div className="utm-conn">
                <span className="badge badge-success">Conectado</span>
                <span className="small muted">
                  Token ••••{conn.access_token.slice(-4)} · {ago(conn.last_sync_at)}
                </span>
                {conn.last_error ? <span className="small" style={{ color: 'var(--danger)' }}>{conn.last_error}</span> : null}
              </div>
              <form action={metaAccountsAction} className="utm-accounts">
                <strong className="small">Contas de anúncio que entram no rastreamento</strong>
                {accounts.map((a) => (
                  <label className="check" key={a.id}>
                    <input type="checkbox" name="accounts" value={a.id} defaultChecked={a.selected} /> {a.name}{' '}
                    <span className="mono small muted">
                      {a.id.replace('act_', '')} · {a.currency}
                    </span>
                  </label>
                ))}
                <div>
                  <button className="btn btn-primary btn-sm" type="submit" disabled={!canManage}>Salvar contas</button>
                </div>
              </form>
              <details style={{ marginTop: 10 }}>
                <summary className="small muted" style={{ cursor: 'pointer' }}>Trocar token ou desconectar</summary>
                <form action={connectMetaAction} className="utm-inline" style={{ marginTop: 8 }}>
                  <label>
                    Novo token
                    <input name="token" type="password" autoComplete="off" placeholder="EAA..." required />
                  </label>
                  <button className="btn btn-sm" type="submit" disabled={!canManage}>Trocar token</button>
                </form>
                <form action={disconnectMetaAction} style={{ marginTop: 8 }}>
                  <button className="btn-sm btn-danger" type="submit" disabled={!canManage}>Desconectar Meta Ads</button>
                </form>
              </details>
            </>
          ) : (
            <form action={connectMetaAction} className="utm-inline">
              <label>
                Token de acesso do Meta Ads
                <input name="token" type="password" autoComplete="off" placeholder="EAA..." required />
              </label>
              <button className="btn btn-primary" type="submit" disabled={!canManage}>Conectar</button>
            </form>
          )}
        </div>
      </div>

      <div className="trk-step">
        <span className="trk-num">2</span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <h2>Coloque as UTMs nos anúncios</h2>
          <p className="small muted">
            No anúncio, em <b>Parâmetros de URL</b>, cole o texto abaixo. A Meta troca os campos entre chaves pelo nome e ID da campanha, do conjunto e do
            anúncio, e é assim que cada venda cai na linha certa.
          </p>
          <div className="trk-copy">
            <code>{META_UTM_PARAMS}</code>
            <CopyButton text={META_UTM_PARAMS} label="Copiar" className="btn btn-primary btn-sm" />
          </div>
        </div>
      </div>

      <div className="trk-step">
        <span className="trk-num">3</span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <h2>Tem página de vendas? Cole este script nela</h2>
          <p className="small muted">
            Ele guarda as UTMs de quem chega pelo anúncio e coloca nos botões que levam ao checkout da Athenys. Cole antes de <code>&lt;/body&gt;</code>. Se o
            anúncio leva direto ao checkout, pule este passo.
          </p>
          <div className="trk-copy">
            <code>{script}</code>
            <CopyButton text={script} label="Copiar" className="btn btn-primary btn-sm" />
          </div>
        </div>
      </div>

      <div className="trk-step">
        <span className="trk-num">4</span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <h2>Gere links rastreados</h2>
          <p className="small muted">Para bio, WhatsApp, e-mail ou influenciador: preencha e copie o link.</p>
          <UtmBuilder checkouts={products.map((p) => ({ id: p.id, name: p.name, url: `${base}/l/${p.link_id}` }))} />
        </div>
      </div>

      <div className="trk-step">
        <span className="trk-num">5</span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <h2>Envie as vendas para o pixel pelo servidor</h2>
          <p className="small muted">
            Com a API de Conversões, cada venda paga vai para a Meta direto do servidor, mesmo com bloqueador de anúncios ou iOS. O evento usa o mesmo ID do pixel
            do navegador, então a venda não conta duas vezes.
          </p>
          <form action={saveCapiAction} className="trk-capi">
            <label>
              ID do pixel
              <input name="pixel_id" defaultValue={capi?.pixel_id ?? ''} inputMode="numeric" placeholder="123456789012345" required />
            </label>
            <label>
              Token da API de Conversões
              <input name="access_token" type="password" autoComplete="off" placeholder={capi ? 'Salvo. Deixe em branco para manter.' : 'Gerenciador de Eventos → Configurações → Gerar token'} />
            </label>
            <label>
              Código de teste (opcional)
              <input name="test_event_code" defaultValue={capi?.test_event_code ?? ''} placeholder="TEST12345" />
            </label>
            <label className="check">
              <input type="checkbox" name="active" defaultChecked={capi ? capi.active === 1 : true} /> Enviar vendas para a Meta
            </label>
            <div>
              <button className="btn btn-primary" type="submit" disabled={!canManage}>Salvar pixel</button>
              {capi ? <span className="small muted" style={{ marginLeft: 10 }}>Atualizado em {formatDateTime(capi.updated_at)}</span> : null}
            </div>
          </form>
          {capi && events.length ? (
            <div className="table-wrap" style={{ marginTop: 14 }}>
              <table>
                <thead>
                  <tr>
                    <th>Quando</th>
                    <th>Evento</th>
                    <th>Cobrança</th>
                    <th>Resultado</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((e) => (
                    <tr key={e.id}>
                      <td className="small">{formatDateTime(e.created_at)}</td>
                      <td>{e.event_name}</td>
                      <td className="mono small">{e.payment_id}</td>
                      <td>
                        <span className={`badge ${e.status === 'sent' ? 'badge-success' : 'badge-danger'}`}>{e.status === 'sent' ? 'Enviado' : 'Falhou'}</span>
                        {e.detail && e.status !== 'sent' ? <div className="small muted">{e.detail}</div> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}
