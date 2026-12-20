import Link from 'next/link';
import { requireMerchant } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { listProducts } from '@/lib/domain/products';
import {
  LEVELS,
  META_UTM_PARAMS,
  getCapiConfig,
  listAdSpend,
  listCapiEvents,
  recentTrackedSales,
  trackingReport,
  utmLabel,
  type Level,
} from '@/lib/domain/tracking';
import { CopyButton } from '@/components/client-ui';
import { UtmBuilder } from '@/components/utm-builder';
import { Empty, Flash, PageHead } from '@/components/ui';
import { appUrl, formatBRL, formatDateTime, parseDateParam } from '@/lib/util';
import { addSpendAction, removeSpendAction, saveCapiAction } from './actions';

export const dynamic = 'force-dynamic';

const PERIODS = [
  { id: 'hoje', label: 'Hoje', days: 1 },
  { id: '7d', label: '7 dias', days: 7 },
  { id: '30d', label: '30 dias', days: 30 },
  { id: '90d', label: '90 dias', days: 90 },
] as const;

const TABS = [
  { id: 'painel', label: 'Painel' },
  { id: 'gastos', label: 'Gastos com anúncios' },
  { id: 'configurar', label: 'Configurar' },
] as const;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Dia de hoje no horário de Brasília. */
const todayBR = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const shiftDay = (day: string, delta: number) => new Date(Date.parse(`${day}T12:00:00Z`) + delta * 86400_000).toISOString().slice(0, 10);

const pct = (n: number) => `${(n * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
const roas = (rev: number, spend: number) => (spend > 0 ? `${(rev / spend).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}x` : '—');

type SP = { aba?: string; periodo?: string; de?: string; ate?: string; nivel?: string; produto?: string; ok?: string; erro?: string };

export default async function RastreamentoPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { merchant, role } = await requireMerchant();
  const sp = await searchParams;
  const tab = TABS.find((t) => t.id === sp.aba)?.id ?? 'painel';
  const level: Level = (Object.keys(LEVELS) as Level[]).find((l) => l === sp.nivel) ?? 'campaign';

  const today = todayBR();
  const custom = DAY.test(sp.de ?? '') && DAY.test(sp.ate ?? '');
  const period = custom ? null : (PERIODS.find((p) => p.id === sp.periodo) ?? PERIODS[1]);
  let fromDay = custom ? sp.de! : shiftDay(today, -(period!.days - 1));
  let toDay = custom ? sp.ate! : today;
  if (fromDay > toDay) [fromDay, toDay] = [toDay, fromDay];

  const products = await listProducts(merchant.id);
  const productId = products.find((p) => p.id === sp.produto)?.id ?? '';

  const qs = (patch: Partial<SP>) => {
    const base: Record<string, string> = {};
    if (custom) {
      base.de = fromDay;
      base.ate = toDay;
    } else base.periodo = period!.id;
    if (productId) base.produto = productId;
    base.nivel = level;
    const merged = { ...base, ...patch } as Record<string, string | undefined>;
    const out = new URLSearchParams();
    for (const [k, v] of Object.entries(merged)) if (v) out.set(k, v);
    return `/dashboard/rastreamento?${out.toString()}`;
  };

  return (
    <>
      <PageHead
        title="Rastreamento"
        description="Saiba qual campanha, conjunto e anúncio trouxe cada venda. Grátis para quem vende na Athenys, sem pagar ferramenta de rastreamento à parte."
      />
      <Flash ok={sp.ok} erro={sp.erro} />

      <nav className="trk-tabs">
        {TABS.map((t) => (
          <Link key={t.id} href={t.id === 'painel' ? qs({}) : `/dashboard/rastreamento?aba=${t.id}`} className={t.id === tab ? 'on' : ''}>
            {t.label}
          </Link>
        ))}
      </nav>

      {tab === 'painel' ? (
        <Painel merchantId={merchant.id} fromDay={fromDay} toDay={toDay} level={level} productId={productId} products={products} period={period?.id ?? ''} custom={custom} qs={qs} />
      ) : tab === 'gastos' ? (
        <Gastos merchantId={merchant.id} today={today} canManage={hasPermission(role, 'links.manage')} />
      ) : (
        <Configurar merchantId={merchant.id} products={products} canManage={hasPermission(role, 'settings.manage')} />
      )}
    </>
  );
}

async function Painel(props: {
  merchantId: string;
  fromDay: string;
  toDay: string;
  level: Level;
  productId: string;
  products: { id: string; name: string }[];
  period: string;
  custom: boolean;
  qs: (p: Partial<SP>) => string;
}) {
  const { merchantId, fromDay, toDay, level, productId, qs } = props;
  const from = parseDateParam(fromDay, 'de', false);
  const to = parseDateParam(toDay, 'ate', true);
  const [{ rows, total }, recent] = await Promise.all([trackingReport({ merchantId, from, to, productId: productId || null }, level), recentTrackedSales(merchantId, 10)]);
  const rowSpend = level === 'campaign' || level === 'source';
  // Conversão só com as linhas que tiveram visita contada (vendas antigas ou sem o checkout rastreado não entram).
  const visited = rows.filter((r) => r.visits > 0);
  const convSales = visited.reduce((t, r) => t + r.sales, 0);

  return (
    <>
      <form className="inline-form trk-filters" action="/dashboard/rastreamento">
        <div className="trk-periods">
          {PERIODS.map((p) => (
            <Link key={p.id} href={qs({ periodo: p.id, de: undefined, ate: undefined })} className={!props.custom && props.period === p.id ? 'on' : ''}>
              {p.label}
            </Link>
          ))}
        </div>
        <input type="date" name="de" defaultValue={fromDay} aria-label="De" />
        <input type="date" name="ate" defaultValue={toDay} aria-label="Até" />
        <select name="produto" defaultValue={productId} aria-label="Produto">
          <option value="">Todos os produtos</option>
          {props.products.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
        <input type="hidden" name="nivel" value={level} />
        <button className="btn-sm" type="submit">Aplicar</button>
      </form>

      <div className="trk-kpis">
        <div><span>Faturamento</span><b>{formatBRL(total.revenueCents)}</b></div>
        <div><span>Gasto com anúncios</span><b>{formatBRL(total.spendCents)}</b></div>
        <div><span>Lucro</span><b className={total.profitCents < 0 ? 'bad' : 'ok'}>{formatBRL(total.profitCents)}</b></div>
        <div><span>ROAS</span><b>{roas(total.revenueCents, total.spendCents)}</b></div>
        <div><span>Vendas</span><b>{total.sales}</b></div>
        <div><span>CPA</span><b>{total.sales && total.spendCents ? formatBRL(Math.round(total.spendCents / total.sales)) : '—'}</b></div>
        <div><span>Visitas no checkout</span><b>{total.visits}</b></div>
        <div><span>Conversão</span><b>{total.visits ? pct(Math.min(1, convSales / total.visits)) : '—'}</b><small>{total.pix} Pix gerados</small></div>
      </div>
      <p className="small muted" style={{ marginTop: -12 }}>
        Lucro = faturamento − taxas da Athenys − gasto com anúncios lançado no período.
      </p>

      <div className="trk-levels">
        {(Object.keys(LEVELS) as Level[]).map((l) => (
          <Link key={l} href={qs({ nivel: l })} className={l === level ? 'on' : ''}>
            {LEVELS[l].label}
          </Link>
        ))}
      </div>

      {rows.length === 0 ? (
        <Empty>Nenhuma visita ou venda neste período. Coloque as UTMs nos seus anúncios (aba Configurar) e os números aparecem aqui.</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{LEVELS[level].label}</th>
                <th className="right">Visitas</th>
                <th className="right">Pix gerados</th>
                <th className="right">Vendas</th>
                <th className="right">Conversão</th>
                <th className="right">Faturamento</th>
                {rowSpend ? (
                  <>
                    <th className="right">Gasto</th>
                    <th className="right">Lucro</th>
                    <th className="right">ROAS</th>
                    <th className="right">CPA</th>
                  </>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const profit = r.netCents - r.spendCents;
                return (
                  <tr key={r.key ?? '_'}>
                    <td>
                      <strong>{r.label}</strong>
                      {r.key && r.key.includes('|') ? <div className="mono small muted">ID {r.key.split('|').slice(1).join('|')}</div> : null}
                    </td>
                    <td className="right mono">{r.visits}</td>
                    <td className="right mono">{r.pix}</td>
                    <td className="right mono">{r.sales}</td>
                    <td className="right mono">{r.visits ? pct(Math.min(1, r.sales / r.visits)) : '—'}</td>
                    <td className="right mono">{formatBRL(r.revenueCents)}</td>
                    {rowSpend ? (
                      <>
                        <td className="right mono">{r.spendCents ? formatBRL(r.spendCents) : '—'}</td>
                        <td className={`right mono ${profit < 0 ? 'trk-bad' : ''}`}>{formatBRL(profit)}</td>
                        <td className="right mono">{roas(r.revenueCents, r.spendCents)}</td>
                        <td className="right mono">{r.sales && r.spendCents ? formatBRL(Math.round(r.spendCents / r.sales)) : '—'}</td>
                      </>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {!rowSpend ? <p className="small muted">O gasto é lançado por campanha. Veja lucro, ROAS e CPA por linha nas visões Origem e Campanha.</p> : null}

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
                  <th>Origem</th>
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
                    <td>{s.utm_campaign ? utmLabel(s.utm_campaign) : '—'}</td>
                    <td>{s.utm_content ? utmLabel(s.utm_content) : '—'}</td>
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

async function Gastos({ merchantId, today, canManage }: { merchantId: string; today: string; canManage: boolean }) {
  const list = await listAdSpend(merchantId, shiftDay(today, -89), today);
  const sum = list.reduce((t, s) => t + s.amount_cents, 0);
  return (
    <>
      <p className="muted" style={{ maxWidth: 680 }}>
        Lance quanto gastou em cada campanha por dia. Use o mesmo nome da campanha que vai na UTM (o nome antes do “|”, ou o valor completo) para o
        lucro e o ROAS aparecerem na linha certa. A importação automática do gasto do Meta Ads chega <span className="badge">Em breve</span>.
      </p>
      <form action={addSpendAction} className="trk-spend-form">
        <label>
          Dia
          <input type="date" name="day" defaultValue={today} required />
        </label>
        <label>
          Origem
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
        <button className="btn btn-primary" type="submit" disabled={!canManage}>Lançar gasto</button>
      </form>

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
                    <td>{s.utm_source || '—'}</td>
                    <td>{s.utm_campaign ? utmLabel(s.utm_campaign) : 'Sem campanha'}</td>
                    <td className="right mono">{formatBRL(s.amount_cents)}</td>
                    <td className="right">
                      {canManage ? (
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

async function Configurar({ merchantId, products, canManage }: { merchantId: string; products: { id: string; name: string; link_id: string }[]; canManage: boolean }) {
  const [capi, events] = await Promise.all([getCapiConfig(merchantId), listCapiEvents(merchantId, 15)]);
  const base = appUrl();
  const script = `<script src="${base}/rastreio.js" async></script>`;
  return (
    <>
      <div className="trk-step">
        <span className="trk-num">1</span>
        <div>
          <h2>Coloque as UTMs nos anúncios da Meta</h2>
          <p className="small muted">
            No Gerenciador de Anúncios, abra o anúncio, vá em <b>Parâmetros de URL</b> e cole o texto abaixo. A Meta troca os campos entre chaves pelo nome
            e ID da campanha, do conjunto e do anúncio. Use o mesmo texto em todos os anúncios.
          </p>
          <div className="trk-copy">
            <code>{META_UTM_PARAMS}</code>
            <CopyButton text={META_UTM_PARAMS} label="Copiar" className="btn btn-primary btn-sm" />
          </div>
        </div>
      </div>

      <div className="trk-step">
        <span className="trk-num">2</span>
        <div>
          <h2>Tem página de vendas? Cole este script nela</h2>
          <p className="small muted">
            Ele guarda as UTMs de quem chega pelo anúncio e coloca nos botões que levam ao checkout da Athenys. Cole antes de <code>&lt;/body&gt;</code> (no
            WordPress, Elementor ou Builderall, use o campo de scripts do rodapé). Se o anúncio leva direto ao checkout, pule este passo.
          </p>
          <div className="trk-copy">
            <code>{script}</code>
            <CopyButton text={script} label="Copiar" className="btn btn-primary btn-sm" />
          </div>
        </div>
      </div>

      <div className="trk-step">
        <span className="trk-num">3</span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <h2>Gere links rastreados</h2>
          <p className="small muted">Para bio, WhatsApp, e-mail, influenciador ou Google Ads: preencha e copie o link.</p>
          <UtmBuilder checkouts={products.map((p) => ({ id: p.id, name: p.name, url: `${base}/l/${p.link_id}` }))} />
        </div>
      </div>

      <div className="trk-step">
        <span className="trk-num">4</span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <h2>Envie as vendas para o pixel da Meta pelo servidor</h2>
          <p className="small muted">
            Com a API de Conversões, cada venda paga vai para a Meta direto do nosso servidor, mesmo com bloqueador de anúncios ou iOS. A Meta otimiza as
            campanhas com vendas reais. O evento usa o mesmo ID do pixel do navegador, então a venda não conta duas vezes.
          </p>
          <form action={saveCapiAction} className="trk-capi">
            <label>
              ID do pixel
              <input name="pixel_id" defaultValue={capi?.pixel_id ?? ''} inputMode="numeric" placeholder="123456789012345" required />
            </label>
            <label>
              Token de acesso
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
          {capi ? (
            <>
              <h3 style={{ marginTop: 18 }}>Últimos envios</h3>
              {events.length === 0 ? (
                <Empty>Nenhuma venda enviada ainda.</Empty>
              ) : (
                <div className="table-wrap">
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
                            {e.detail ? <div className="small muted">{e.detail}</div> : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>
      <p className="small muted">Google Ads e TikTok pela API de conversões: <span className="badge">Em breve</span></p>
    </>
  );
}
