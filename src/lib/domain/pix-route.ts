import { db } from '../db';
import { configuredProviders, getPixProvider, pixProviderNamed, PROVIDER_NAMES, providerNumber, type PixProvider } from '../providers';
import { addMinutes, AppError, nowIso } from '../util';
import { audit } from './audit';
import { setSetting } from './settings';

/**
 * Rota do Pix: por qual parceiro saem as cobranças de cada conta. A conta só usa as rotas que a equipe liberou para ela
 * (merchant_pix_grants) e põe em ordem: a primeira recebe as vendas e, se ela não gerar o Pix, a próxima entra (veja pix-charge.ts).
 * Quem não escolhe começa pela padrão (PIX_PROVIDER), se estiver liberada. Com a ordem automática, quem converte mais vem primeiro.
 * Sem nenhuma liberada e ligada, a conta não gera Pix: a venda nunca sai por uma rota que a equipe não liberou.
 * A equipe pode desligar qualquer uma, até a padrão: quem estava nela passa na hora para a próxima ligada e volta quando ela for religada.
 * A cobrança já criada continua no parceiro em que nasceu, mesmo se a conta trocar de rota depois.
 */
const OFF_KEY = 'pix_routes_off';
/** Nome da instituição, só para o painel do administrador. */
const INSTITUTIONS: Record<string, string> = { efi: 'Efí', eleva: 'Eleva', medusa: 'Medusa', asaas: 'Asaas', eleva2: 'Eleva 2', eleva3: 'Eleva 3', eleva4: 'Eleva 4' };
/** Nomes que a equipe dá às rotas no painel, como estão no parceiro. Aparecem no lugar do nome da instituição. */
const NAMES_KEY = 'pix_route_names';
/** 'all': a conta criada agora já nasce com todas as rotas. Sem isso, nasce sem nenhuma e a equipe libera na aprovação. */
const NEW_ACCOUNTS_KEY = 'pix_new_accounts';
/** Conversão de cada adquirente para a ordem automática, refeita a cada hora: `efi:0.52,medusa:0.61`. */
const RANK_KEY = 'pix_route_rank';

/** Dados do comprador: `payer` é o e-mail com o CPF ou CNPJ, `phone` é o celular com DDD. */
export type PixNeeds = { payer: boolean; phone: boolean };
const NOTHING: PixNeeds = { payer: false, phone: false };
const needsOf = (p: PixProvider): PixNeeds => ({ payer: !!p.needsPayer, phone: !!p.needsPhone });

/** O vendedor vê a adquirente pelo número, nunca pelo nome da instituição. */
const routeLabel = (name: string): string => `Adquirente ${providerNumber(name)}`;

/**
 * Adquirente nova começa desligada e os vendedores nem a veem, até a equipe ligar pela primeira vez (`+nome` na lista):
 * dá tempo de conferir a taxa dela e fazer um Pix real antes.
 */
const START_OFF = ['medusa', 'asaas'];

const parseList = (value: string | null | undefined): string[] => (value ?? '').split(',').filter(Boolean);
/** Ainda não foi ligada nenhuma vez. */
const isNew = (name: string, list: string[]): boolean => START_OFF.includes(name) && !list.includes(name) && !list.includes(`+${name}`);
const parseOff = (value: string | null | undefined): string[] => {
  const list = parseList(value);
  return [...list.filter((n) => !n.startsWith('+')), ...START_OFF.filter((n) => isNew(n, list))];
};

interface RouteRow {
  chosen: string | null;
  granted: string | null;
  off: string | null;
  /** Ordem que a conta salvou. */
  queue: string | null;
  auto: number | null;
  rank: string | null;
  /** Teste A/B rodando: `id|a|b|vendas até agora`. */
  test: string | null;
}

/** Teste A/B desta conta. `turn`: de quem é a próxima venda. Uma para cada, para as duas receberem a mesma quantidade. */
function runningTest(row: RouteRow | undefined): { id: string; pair: [string, string]; turn: number } | null {
  if (!row?.test) return null;
  const [id, a, b, sales] = row.test.split('|');
  return { id, pair: [a, b], turn: Number(sales) % 2 };
}

/** As duas do teste, quando as duas podem receber vendas. Com uma em manutenção, o teste espera e vale a ordem da conta. */
function testPair(row: RouteRow | undefined, routes: PixProvider[]): [PixProvider, PixProvider] | null {
  const pair = runningTest(row)?.pair.map((n) => routes.find((p) => p.name === n));
  return pair?.[0] && pair[1] ? [pair[0], pair[1]] : null;
}

const TEST_SQL = `SELECT t.id || '|' || t.a || '|' || t.b || '|' || (SELECT COUNT(*) FROM pix_ab_sales s WHERE s.test_id = t.id) FROM pix_ab_tests t WHERE t.ended_at IS NULL AND t.merchant_id = `;

/** `owner`: a consulta que diz de qual conta é o `id`. Por padrão, o próprio `id` já é o da conta. */
function readRoute(id: string, owner = '?'): Promise<RouteRow | undefined> {
  return db().first<RouteRow>(
    `SELECT (SELECT provider FROM merchant_pix_routes WHERE merchant_id = ${owner}) AS chosen,
            (SELECT group_concat(provider) FROM merchant_pix_grants WHERE merchant_id = ${owner}) AS granted, (SELECT value FROM settings WHERE key = ?) AS off,
            (SELECT providers FROM merchant_pix_order WHERE merchant_id = ${owner}) AS queue, (SELECT auto FROM merchant_pix_order WHERE merchant_id = ${owner}) AS auto,
            (SELECT value FROM settings WHERE key = ?) AS rank, (${TEST_SQL}${owner}) AS test`,
    [id, id, OFF_KEY, id, id, RANK_KEY, id],
  );
}

/** A padrão da plataforma ou, com ela desligada, a primeira que estiver ligada. */
function fallbackRoute(main: PixProvider, off: string[]): PixProvider {
  if (!off.includes(main.name)) return main;
  return configuredProviders().find((p) => !off.includes(p.name)) ?? main;
}

/**
 * Todas as adquirentes, na ordem desta conta: a escolhida, a ordem que ela salvou e o resto na ordem da plataforma.
 * Na ordem automática, quem converte acima do limite vem primeiro e quem está abaixo dele vai para o fim; sem vendas que bastem para medir, fica no meio.
 */
function orderedRoutes(row: RouteRow | undefined): PixProvider[] {
  const all = configuredProviders();
  const names = [...new Set([...(row?.chosen ? [row.chosen] : []), ...parseList(row?.queue), ...all.map((p) => p.name)])];
  const list = names.map((n) => all.find((p) => p.name === n)).filter((p) => p !== undefined);
  if (!row?.auto) return list;
  const rates = new Map(parseList(row.rank).map((r) => [r.split(':')[0], Number(r.split(':')[1])]));
  const group = (p: PixProvider) => { const r = rates.get(p.name); return r === undefined ? 1 : r >= LOW_RATE ? 0 : 2; };
  return list.sort((a, b) => group(a) - group(b) || (rates.get(b.name) ?? 0) - (rates.get(a.name) ?? 0));
}

/** As rotas que a conta pode usar agora, na ordem dela: liberadas, com chaves e ligadas. A primeira recebe as vendas, as outras são a reserva. */
function usableRoutes(row: RouteRow | undefined, main: PixProvider): PixProvider[] {
  const off = parseOff(row?.off);
  const granted = parseList(row?.granted);
  const fallback = fallbackRoute(main, off).name;
  return orderedRoutes(row).filter((p) => granted.includes(p.name) && (p.name === fallback || !off.includes(p.name)));
}

/**
 * Por onde uma cobrança nova desta conta pode sair, em ordem, lido na hora: a troca vale também para links e produtos que já estavam ativos.
 * `missing`: o que uma venda pela API não trouxe do comprador. Vai para a frente a primeira que não exija, quando houver.
 * Com um teste A/B rodando, a primeira é a da vez e a outra do teste fica logo atrás. `testId` vem só quando as duas podiam receber esta venda.
 * Vazio sem parceiro na plataforma (chave Pix estática). Conta sem rota é recusada. Quem lê a mensagem pode ser o comprador.
 */
export async function pixRoutesOrThrow(merchantId: string, missing: PixNeeds = NOTHING): Promise<{ routes: PixProvider[]; testId: string | null }> {
  const main = getPixProvider();
  if (!main) return { routes: [], testId: null };
  const row = await readRoute(merchantId);
  const routes = usableRoutes(row, main);
  if (!routes.length) throw new AppError('O Pix desta loja ainda não está liberado. Fale com a loja.', 409, 'no_pix_route');
  const fits = routes.filter((p) => canCharge(p, missing));
  const pair = testPair(row, fits);
  if (!pair) return { routes: fits.length ? fits : routes, testId: null };
  const { id, turn } = runningTest(row)!;
  return { routes: [pair[turn], pair[1 - turn], ...fits.filter((p) => !pair.includes(p))], testId: id };
}

/** A rota aceita a venda sem os dados do comprador que faltam? */
export const canCharge = (p: PixProvider, missing: PixNeeds): boolean => !(missing.payer && p.needsPayer) && !(missing.phone && p.needsPhone);

/** O que pedir ao comprador. Num teste A/B, o que qualquer uma das duas exija: o formulário é o mesmo para as duas. */
function needsFor(row: RouteRow | undefined): PixNeeds {
  const main = getPixProvider();
  if (!main) return NOTHING;
  const routes = usableRoutes(row, main);
  const asking = (testPair(row, routes) ?? routes.slice(0, 1)).map(needsOf);
  return { payer: asking.some((n) => n.payer), phone: asking.some((n) => n.phone) };
}

/** O que a rota desta conta exige do comprador. O checkout e o painel usam para pedir. */
export async function pixNeeds(merchantId: string): Promise<PixNeeds> {
  return needsFor(await readRoute(merchantId));
}

/** O mesmo, para um checkout criado pela API: a loja pode ter trocado de adquirente depois de abrir o pedido. */
export async function checkoutNeeds(checkoutId: string): Promise<PixNeeds> {
  return needsFor(await readRoute(checkoutId, '(SELECT merchant_id FROM checkout_sessions WHERE id = ?)'));
}

/** Adquirente em uso, para mostrar no painel. Sem nome quando só existe uma ou quando um teste A/B divide as vendas. */
export async function activeAcquirer(merchantId: string): Promise<{ label: string; needsPayer: boolean; needsPhone: boolean } | null> {
  const { routes, current, needs, test } = await routesFor(merchantId);
  return current && { label: routes.length > 1 && !test ? current.label : '', needsPayer: needs.payer, needsPhone: needs.phone };
}

export interface PixRoute {
  /** Número da adquirente. O nome da instituição não sai do servidor. */
  id: string;
  label: string;
  needsPayer: boolean;
  needsPhone: boolean;
  /** A padrão da plataforma. Com ela desligada, passa a ser a próxima ligada. */
  isDefault: boolean;
  /** Desligada pela equipe: o vendedor vê "Em manutenção" e não consegue escolher. */
  on: boolean;
}

/** Rotas com chaves configuradas, na ordem dos números. */
function allRoutes(off: string[]): (PixRoute & { provider: string })[] {
  const main = getPixProvider();
  if (!main) return [];
  const fallback = fallbackRoute(main, off).name;
  return configuredProviders()
    .map((p) => ({ id: String(providerNumber(p.name)), label: routeLabel(p.name), needsPayer: !!p.needsPayer, needsPhone: !!p.needsPhone, isDefault: p.name === fallback, on: p.name === fallback || !off.includes(p.name), provider: p.name }))
    .sort((a, b) => Number(a.id) - Number(b.id));
}

/** As adquirentes que o vendedor vê, na ordem da conta dele. */
export async function routesFor(merchantId: string) {
  const main = getPixProvider();
  if (!main) return { routes: [], current: null, paused: null, auto: false, needs: NOTHING, test: null };
  const row = await readRoute(merchantId);
  const list = parseList(row?.off);
  const granted = parseList(row?.granted);
  const order = orderedRoutes(row).map((p) => p.name);
  const routes = allRoutes(parseOff(row?.off))
    .filter((r) => granted.includes(r.provider) && (r.on || !isNew(r.provider, list)))
    .sort((a, b) => order.indexOf(a.provider) - order.indexOf(b.provider));
  const current = routes.find((r) => r.on) ?? null;
  return { routes, current, paused: current && routes[0] !== current ? routes[0] : null, auto: !!row?.auto, needs: needsFor(row), test: runningTest(row) };
}

/** A adquirente desta conta está em manutenção? Diz qual é e por onde o Pix está saindo enquanto isso. `blocked`: a conta não tem por onde gerar Pix. */
export async function acquirerNotice(merchantId: string): Promise<{ label: string; using: string } | 'blocked' | null> {
  const { current, paused } = await routesFor(merchantId);
  if (!current) return getPixProvider() ? 'blocked' : null;
  return paused && { label: paused.label, using: current.label };
}

/** Abaixo disso a porcentagem ainda muda muito a cada venda. */
const FEW = 20;
const DAYS = 30;

export interface PixRouteStats {
  /** Pix pagos entre os gerados, em toda a plataforma. `null` sem nenhum Pix encerrado. */
  rate: number | null;
  few: boolean;
  /** Só desta conta. */
  own: { paid: number; total: number };
  /** Tempo médio entre gerar o Pix e o pagamento, em segundos. */
  seconds: number | null;
}

/** Conversão abaixo disso é sinal de problema: a equipe desliga a adquirente até arrumar. */
export const LOW_RATE = 0.4;

/** Conversão dos últimos 30 dias por parceiro. O Pix que ainda está no prazo para pagar não entra na conta. */
async function routeStats(merchantId: string): Promise<Map<string, PixRouteStats & { total: number; paid: number; cents: number; day: { paid: number; total: number } }>> {
  const rows = await db().all<{ provider: string; total: number; paid: number; cents: number; d_total: number; d_paid: number; own_total: number; own_paid: number; seconds: number | null }>(
    `SELECT r.provider, COUNT(*) AS total, SUM(p.paid_at IS NOT NULL) AS paid,
            SUM(p.merchant_id = ?) AS own_total, SUM(p.merchant_id = ? AND p.paid_at IS NOT NULL) AS own_paid,
            SUM(CASE WHEN p.status = 'paid' THEN p.amount_cents ELSE 0 END) AS cents, SUM(p.created_at >= ?) AS d_total, SUM(p.created_at >= ? AND p.paid_at IS NOT NULL) AS d_paid,
            AVG(CASE WHEN p.paid_at IS NOT NULL THEN (julianday(p.paid_at) - julianday(p.created_at)) * 86400 END) AS seconds
       FROM payment_provider_refs r JOIN payments p ON p.id = r.payment_id
      WHERE r.created_at >= ? AND NOT (p.status = 'pending' AND p.expires_at > ?)
      GROUP BY r.provider`,
    [merchantId, merchantId, addMinutes(-1440), addMinutes(-1440), addMinutes(-DAYS * 1440), nowIso()],
  );
  return new Map(rows.map((r) => [r.provider, { rate: r.paid / r.total, few: r.total < FEW, own: { paid: r.own_paid, total: r.own_total }, seconds: r.seconds, total: r.total, paid: r.paid, cents: r.cents, day: { paid: r.d_paid, total: r.d_total } }]));
}

const NO_STATS: PixRouteStats = { rate: null, few: true, own: { paid: 0, total: 0 }, seconds: null };

/** Adquirentes desta conta, na ordem, com a conversão de cada uma, a que está valendo e a que está em manutenção na frente dela. */
export async function listPixRoutes(merchantId: string): Promise<{ routes: (PixRoute & { stats: PixRouteStats })[]; current: string | null; paused: string | null; auto: boolean }> {
  const [{ routes, current, paused, auto }, stats] = await Promise.all([routesFor(merchantId), routeStats(merchantId)]);
  // Só os campos que o vendedor pode ver: o nome da instituição e os totais da plataforma ficam no servidor.
  const pick = (provider: string): PixRouteStats => {
    const { rate, few, own, seconds } = stats.get(provider) ?? NO_STATS;
    return { rate, few, own, seconds };
  };
  return { routes: routes.map(({ provider, ...r }) => ({ ...r, stats: pick(provider) })), current: current?.id ?? null, paused: paused?.id ?? null, auto };
}

/** Salva a ordem da conta. `ids` pode ter só as que mudaram para a frente: as outras seguem na ordem em que estavam. */
export async function savePixOrder(merchantId: string, ids: string[], actorId: string, auto = false): Promise<void> {
  const before = await routesFor(merchantId);
  const picked = ids.map((id) => before.routes.find((r) => r.id === id));
  if (picked.some((r) => !r) || (!auto && picked.length && !picked.some((r) => r!.on))) throw new AppError('Esta adquirente não está disponível para a sua conta no momento.', 400, 'invalid_route');
  const order = [...new Set([...picked, ...before.routes].map((r) => r!.provider))];
  if (!order.length) return;
  const now = nowIso();
  await db().run(
    `INSERT INTO merchant_pix_order (merchant_id, providers, auto, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(merchant_id) DO UPDATE SET providers = excluded.providers, auto = excluded.auto, updated_at = excluded.updated_at`,
    [merchantId, order.join(','), auto ? 1 : 0, now],
  );
  await setChosen(merchantId, order[0], now);
  // Quem liga a ordem automática já vê a lista pela conversão, sem esperar o relógio.
  if (auto) await refreshRouteRank();
  const after = await routesFor(merchantId);
  if (after.current?.id !== before.current?.id || after.auto !== before.auto) {
    await audit({ merchantId, actorType: 'merchant', actorId, action: 'pix_route.changed', target: merchantId, details: { from: before.current?.provider, to: after.current?.provider, auto } });
  }
}

const setChosen = (merchantId: string, provider: string, now: string) =>
  db().run(
    `INSERT INTO merchant_pix_routes (merchant_id, provider, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(merchant_id) DO UPDATE SET provider = excluded.provider, updated_at = excluded.updated_at`,
    [merchantId, provider, now],
  );

/** Refaz, no máximo uma vez por hora, a conversão que a ordem automática usa. Com poucas vendas a porcentagem engana: fica de fora. */
export async function refreshRouteRank(): Promise<void> {
  const d = db();
  await d.run(`INSERT OR IGNORE INTO settings (key, value) VALUES ('pix_route_rank_at', '')`);
  const r = await d.run(`UPDATE settings SET value = ? WHERE key = 'pix_route_rank_at' AND value < ?`, [nowIso(), addMinutes(-60)]);
  if (!r.changes) return;
  const stats = await routeStats('');
  await setSetting(RANK_KEY, [...stats].filter(([, s]) => !s.few && s.rate !== null).map(([name, s]) => `${name}:${s.rate!.toFixed(4)}`).join(','));
}

/** Recusas desta conta nas últimas 24 horas, para o vendedor ver a reserva trabalhando. `id` é o número da adquirente. */
export async function recentSwaps(merchantId: string): Promise<{ id: string; saved: number; lost: number }[]> {
  const rows = await db().all<{ provider: string; saved: number; total: number }>(
    `SELECT provider, COUNT(saved_by) AS saved, COUNT(*) AS total FROM pix_route_failures WHERE merchant_id = ? AND created_at >= ? GROUP BY provider`,
    [merchantId, addMinutes(-1440)],
  );
  return rows.map((r) => ({ id: String(providerNumber(r.provider)), saved: r.saved, lost: r.total - r.saved }));
}

/** Adquirente em que uma cobrança nasceu. `null` quando ela não passou por parceiro. */
export async function routeOfPayment(paymentId: string): Promise<string | null> {
  const r = await db().first<{ provider: string }>('SELECT provider FROM payment_provider_refs WHERE payment_id = ?', [paymentId]);
  return r ? routeLabel(r.provider) : null;
}

export type PlatformRoute = PixRoute & { provider: string; institution: string; nick: string; merchants: number; isNew: boolean };

/** Visão da plataforma: cada adquirente, a instituição por trás, se está ligada e quantas contas podem usá-la. */
export async function platformPixRoutes(): Promise<PlatformRoute[]> {
  if (!getPixProvider()) return [];
  const [settings, counts] = await Promise.all([
    db().all<{ key: string; value: string }>('SELECT key, value FROM settings WHERE key IN (?, ?)', [OFF_KEY, NAMES_KEY]),
    db().all<{ provider: string; n: number }>('SELECT provider, COUNT(*) AS n FROM merchant_pix_grants GROUP BY provider'),
  ]);
  const value = (key: string) => settings.find((s) => s.key === key)?.value;
  const list = parseList(value(OFF_KEY));
  const names = JSON.parse(value(NAMES_KEY) || '{}') as Record<string, string>;
  return allRoutes(parseOff(value(OFF_KEY))).map((r) => ({
    ...r,
    isNew: !r.on && isNew(r.provider, list),
    nick: names[r.provider] ?? '',
    institution: names[r.provider] || (INSTITUTIONS[r.provider] ?? r.provider),
    merchants: counts.find((c) => c.provider === r.provider)?.n ?? 0,
  }));
}

export type AcquirerHealth = PlatformRoute & {
  /** Últimos 30 dias, a mesma conta que o vendedor vê. */
  rate: number | null; paid: number; total: number; cents: number; few: boolean; low: boolean;
  /** Últimas 24 horas. */
  day: { paid: number; total: number };
  /** Vezes em que ela não gerou o Pix nas últimas 24 horas, e quantas dessas vendas a reserva salvou. */
  failures: { total: number; saved: number };
};

/** A conversão de cada adquirente, para a equipe decidir se desliga alguma. */
export async function acquirerHealth(): Promise<AcquirerHealth[]> {
  const [routes, stats, failed] = await Promise.all([
    platformPixRoutes(),
    routeStats(''),
    db().all<{ provider: string; total: number; saved: number }>('SELECT provider, COUNT(*) AS total, COUNT(saved_by) AS saved FROM pix_route_failures WHERE created_at >= ? GROUP BY provider', [addMinutes(-1440)]),
  ]);
  return routes.map((r) => {
    const s = stats.get(r.provider);
    const rate = s?.rate ?? null;
    return { ...r, rate, paid: s?.paid ?? 0, total: s?.total ?? 0, cents: s?.cents ?? 0, few: s?.few ?? true, low: rate !== null && rate < LOW_RATE, day: s?.day ?? { paid: 0, total: 0 }, failures: failed.find((f) => f.provider === r.provider) ?? { total: 0, saved: 0 } };
  });
}

/** Liga ou desliga uma adquirente para todas as contas. Uma sempre fica ligada, para nenhuma loja parar de vender. */
export async function setPixRouteOn(id: string, on: boolean, adminId: string): Promise<string> {
  const routes = await platformPixRoutes();
  const target = routes.find((r) => r.id === id);
  if (!target) throw new AppError('Adquirente não encontrada.', 404, 'not_found');
  if (!on && !routes.some((r) => r.on && r.id !== id)) throw new AppError('Esta é a única adquirente ligada. Ligue outra antes de desligar.', 400, 'last_route');
  const partner = on ? pixProviderNamed(target.provider) : null;
  if (partner?.prepare) {
    const admin = await db().first<{ email: string }>('SELECT email FROM users WHERE id = ?', [adminId]);
    await partner.prepare(admin?.email ?? '');
  }
  const list = routes.flatMap((r) => {
    if (r.id === id ? !on : !r.on) return r.isNew ? [] : [r.provider];
    return START_OFF.includes(r.provider) ? [`+${r.provider}`] : [];
  });
  await setSetting(OFF_KEY, list.join(','));
  await audit({ merchantId: null, actorType: 'admin', actorId: adminId, action: on ? 'pix_route.enabled' : 'pix_route.disabled', target: target.provider });
  return target.institution;
}

/** Nome de uma rota, só para a equipe. Vazio volta para o nome da instituição. */
export async function nameRoute(id: string, nick: string, adminId: string): Promise<void> {
  const routes = await platformPixRoutes();
  const target = routes.find((r) => r.id === id);
  if (!target) throw new AppError('Adquirente não encontrada.', 404, 'not_found');
  const names = Object.fromEntries(routes.map((r) => [r.provider, r === target ? nick.trim().slice(0, 30) : r.nick]).filter(([, n]) => n));
  await setSetting(NAMES_KEY, JSON.stringify(names));
  await audit({ merchantId: null, actorType: 'admin', actorId: adminId, action: 'pix_route.named', target: target.provider });
}

/** Uma rota de uma conta, para a equipe marcar. */
export interface RouteOption {
  provider: string;
  name: string;
  label: string;
  /** Ligada para a plataforma. Desligada, a conta espera por ela. */
  on: boolean;
}

export interface AccountRoutes {
  granted: string[];
  /** A principal escolhida, se ainda estiver liberada. Vazio também quando a conta usa a ordem automática. */
  primary: string;
  /** Por onde o Pix está saindo agora. Vazio: a conta não gera Pix. */
  using: string;
  /** Quem entra se ela recusar, em ordem. */
  next: string[];
  /** As duas que dividem as vendas em um teste A/B. Vazio sem teste. */
  test: string[];
}

function accountRoutes(row: RouteRow | undefined, options: RouteOption[]): AccountRoutes {
  const main = getPixProvider();
  const granted = parseList(row?.granted).filter((p) => options.some((o) => o.provider === p));
  const [using = '', ...next] = main ? usableRoutes(row, main).map((p) => p.name) : [];
  return { granted, primary: !row?.auto && row?.chosen && granted.includes(row.chosen) ? row.chosen : '', using, next, test: runningTest(row)?.pair ?? [] };
}

/** As rotas que a equipe pode liberar. A que ainda não foi ligada nenhuma vez fica de fora. */
export async function routeOptions(): Promise<RouteOption[]> {
  return (await platformPixRoutes()).filter((r) => !r.isNew).map((r) => ({ provider: r.provider, name: r.institution, label: r.label, on: r.on }));
}

/** Rotas de uma conta, para a página do seller. */
export async function merchantRoutes(merchantId: string): Promise<{ options: RouteOption[]; routes: AccountRoutes }> {
  const [options, row] = await Promise.all([routeOptions(), readRoute(merchantId)]);
  return { options, routes: accountRoutes(row, options) };
}

/** Todas as contas com as rotas delas, em uma consulta só. As que estão sem Pix vêm primeiro. */
export async function routesByMerchant(q = ''): Promise<{ options: RouteOption[]; accounts: (AccountRoutes & { id: string; name: string; email: string; status: string })[] }> {
  const term = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  const [options, rows, set] = await Promise.all([
    routeOptions(),
    db().all<Omit<RouteRow, 'off' | 'rank'> & { id: string; brand_name: string; email: string; status: string }>(
      `SELECT m.id, m.brand_name, u.email, m.status, r.provider AS chosen, o.providers AS queue, o.auto, (${TEST_SQL}m.id) AS test, (SELECT group_concat(provider) FROM merchant_pix_grants g WHERE g.merchant_id = m.id) AS granted
         FROM merchants m JOIN users u ON u.id = m.user_id
         LEFT JOIN merchant_pix_routes r ON r.merchant_id = m.id
         LEFT JOIN merchant_pix_order o ON o.merchant_id = m.id
         LEFT JOIN merchant_controls c ON c.merchant_id = m.id
        WHERE c.closed_at IS NULL AND (? = '' OR LOWER(m.brand_name) LIKE LOWER(?) ESCAPE '\\' OR LOWER(u.email) LIKE LOWER(?) ESCAPE '\\')
        ORDER BY m.brand_name LIMIT 300`,
      [q, term, term],
    ),
    db().first<{ off: string | null; rank: string | null }>('SELECT (SELECT value FROM settings WHERE key = ?) AS off, (SELECT value FROM settings WHERE key = ?) AS rank', [OFF_KEY, RANK_KEY]),
  ]);
  const accounts = rows.map((m) => ({ id: m.id, name: m.brand_name, email: m.email, status: m.status, ...accountRoutes({ ...m, off: set?.off ?? null, rank: set?.rank ?? null }, options) }));
  return { options, accounts: accounts.sort((a, b) => Number(!!a.using) - Number(!!b.using)) };
}

const marks = (list: unknown[]) => list.map(() => '?').join(', ');

/** Define de uma vez as rotas liberadas para a conta e a principal. Vale para as próximas cobranças. */
export async function setMerchantRoutes(merchantId: string, providers: string[], primary: string | null, adminId: string): Promise<void> {
  const [merchant, options] = await Promise.all([db().first('SELECT id FROM merchants WHERE id = ?', [merchantId]), routeOptions()]);
  if (!merchant) throw new AppError('Loja não encontrada.', 404, 'not_found');
  // Só mexe no que a equipe viu na tela: a liberação de uma rota ainda escondida continua guardada.
  const shown = options.map((o) => o.provider);
  const wanted = shown.filter((p) => providers.includes(p));
  const removed = shown.filter((p) => !wanted.includes(p));
  const main = primary && wanted.includes(primary) ? primary : null;
  const now = nowIso();
  // Libera antes de retirar: entre uma coisa e outra, a conta nunca fica sem rota.
  if (wanted.length) await db().run(`INSERT OR IGNORE INTO merchant_pix_grants (merchant_id, provider, created_at) VALUES ${wanted.map(() => '(?, ?, ?)').join(', ')}`, wanted.flatMap((p) => [merchantId, p, now]));
  if (main) {
    // A equipe trocou a principal: o teste A/B da conta termina, senão a troca não valeria.
    await db().run(
      'UPDATE pix_ab_tests SET ended_at = ? WHERE merchant_id = ? AND ended_at IS NULL AND NOT EXISTS (SELECT 1 FROM merchant_pix_routes r WHERE r.merchant_id = pix_ab_tests.merchant_id AND r.provider = ?)',
      [now, merchantId, main],
    );
    await setChosen(merchantId, main, now);
    // A equipe marcou uma principal: ela vale mais que a ordem automática da conta.
    await db().run('UPDATE merchant_pix_order SET auto = 0, updated_at = ? WHERE merchant_id = ? AND auto = 1', [now, merchantId]);
  } else {
    await db().run('DELETE FROM merchant_pix_routes WHERE merchant_id = ?', [merchantId]);
  }
  if (removed.length) await db().run(`DELETE FROM merchant_pix_grants WHERE merchant_id = ? AND provider IN (${marks(removed)})`, [merchantId, ...removed]);
  await audit({ merchantId, actorType: 'admin', actorId: adminId, action: 'pix_route.grants_changed', target: merchantId, details: { routes: wanted, primary: main } });
}

/** Conta criada agora já pode gerar Pix por todas as rotas, ou espera a equipe liberar? */
export async function newAccountsGetRoutes(): Promise<boolean> {
  return (await db().first<{ value: string }>('SELECT value FROM settings WHERE key = ?', [NEW_ACCOUNTS_KEY]))?.value === 'all';
}

export async function setNewAccountsGetRoutes(on: boolean, adminId: string): Promise<void> {
  await setSetting(NEW_ACCOUNTS_KEY, on ? 'all' : 'none');
  await audit({ merchantId: null, actorType: 'admin', actorId: adminId, action: 'pix_route.new_accounts', details: { routes: on ? 'all' : 'none' } });
}

/** Chamado no cadastro. */
export async function grantToNewAccount(merchantId: string): Promise<void> {
  if (!(await newAccountsGetRoutes())) return;
  await db().run(`INSERT OR IGNORE INTO merchant_pix_grants (merchant_id, provider, created_at) VALUES ${PROVIDER_NAMES.map(() => '(?, ?, ?)').join(', ')}`, PROVIDER_NAMES.flatMap((p) => [merchantId, p, nowIso()]));
}
