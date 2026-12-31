import { db } from '../db';
import { configuredProviders, getPixProvider, pixProviderNamed, PROVIDER_NAMES, providerNumber, type PixProvider } from '../providers';
import { addMinutes, AppError, nowIso } from '../util';
import { audit } from './audit';
import { setSetting } from './settings';

/**
 * Rota do Pix: por qual parceiro saem as cobranças de cada conta. A conta só usa as rotas que a equipe liberou para ela
 * (merchant_pix_grants) e escolhe a principal entre elas. Quem não escolhe usa a padrão (PIX_PROVIDER), se estiver liberada, ou a primeira liberada.
 * Sem nenhuma liberada e ligada, a conta não gera Pix: a venda nunca sai por uma rota que a equipe não liberou.
 * A equipe pode desligar qualquer uma, até a padrão: quem estava nela passa na hora para a próxima ligada e volta quando ela for religada.
 * A cobrança já criada continua no parceiro em que nasceu, mesmo se a conta trocar de rota depois.
 */
const OFF_KEY = 'pix_routes_off';
/** Nome da instituição, só para o painel do administrador. */
const INSTITUTIONS: Record<string, string> = { efi: 'Efí', eleva: 'Eleva', medusa: 'Medusa', asaas: 'Asaas', eleva2: 'Eleva 2', eleva3: 'Eleva 3', eleva4: 'Eleva 4' };
/** Apelidos que a equipe dá às rotas no painel, para diferenciar as contas da mesma instituição. */
const NAMES_KEY = 'pix_route_names';
/** 'all': a conta criada agora já nasce com todas as rotas. Sem isso, nasce sem nenhuma e a equipe libera na aprovação. */
const NEW_ACCOUNTS_KEY = 'pix_new_accounts';

/** Dados do comprador: `payer` é o e-mail com o CPF ou CNPJ, `phone` é o celular com DDD. */
export type PixNeeds = { payer: boolean; phone: boolean };
const NOTHING: PixNeeds = { payer: false, phone: false };
const needsOf = (p: PixProvider | null): PixNeeds => ({ payer: !!p?.needsPayer, phone: !!p?.needsPhone });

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
}

/** `owner`: a consulta que diz de qual conta é o `id`. Por padrão, o próprio `id` já é o da conta. */
function readRoute(id: string, owner = '?'): Promise<RouteRow | undefined> {
  return db().first<RouteRow>(
    `SELECT (SELECT provider FROM merchant_pix_routes WHERE merchant_id = ${owner}) AS chosen,
            (SELECT group_concat(provider) FROM merchant_pix_grants WHERE merchant_id = ${owner}) AS granted, (SELECT value FROM settings WHERE key = ?) AS off`,
    [id, id, OFF_KEY],
  );
}

/** A padrão da plataforma ou, com ela desligada, a primeira que estiver ligada. */
function fallbackRoute(main: PixProvider, off: string[]): PixProvider {
  if (!off.includes(main.name)) return main;
  return configuredProviders().find((p) => !off.includes(p.name)) ?? main;
}

/** As rotas que a conta pode usar agora: liberadas para ela, com chaves e ligadas. A padrão vem primeiro. */
function usableRoutes(row: RouteRow | undefined, main: PixProvider): PixProvider[] {
  const off = parseOff(row?.off);
  const granted = parseList(row?.granted);
  const fallback = fallbackRoute(main, off).name;
  return configuredProviders().filter((p) => granted.includes(p.name) && (p.name === fallback || !off.includes(p.name)));
}

/** A escolha da conta ou, se ela não vale agora, a primeira que ela pode usar. */
function resolveRoute(row: RouteRow | undefined, main: PixProvider): PixProvider | null {
  const usable = usableRoutes(row, main);
  return usable.find((p) => p.name === row?.chosen) ?? usable[0] ?? null;
}

/**
 * Parceiro das cobranças novas desta conta, lido na hora: a troca vale também para links e produtos que já estavam ativos.
 * `missing`: o que uma venda pela API não trouxe do comprador. Se a rota exige, usa outra da conta que não exija, quando houver.
 * `null` sem parceiro na plataforma (chave Pix estática) ou sem rota liberada: `pixRouteOrThrow` separa os dois.
 */
export async function pixRouteFor(merchantId: string, missing: PixNeeds = NOTHING): Promise<PixProvider | null> {
  const main = getPixProvider();
  if (!main) return null;
  const row = await readRoute(merchantId);
  const route = resolveRoute(row, main);
  const lacks = (p: PixProvider) => (missing.payer && !!p.needsPayer) || (missing.phone && !!p.needsPhone);
  if (!route || !lacks(route)) return route;
  return usableRoutes(row, main).find((p) => !lacks(p)) ?? route;
}

/** Para criar a cobrança: conta sem rota é recusada, em vez de cair na chave Pix estática. Quem lê a mensagem pode ser o comprador. */
export async function pixRouteOrThrow(merchantId: string, missing: PixNeeds = NOTHING): Promise<PixProvider | null> {
  const route = await pixRouteFor(merchantId, missing);
  if (!route && getPixProvider()) throw new AppError('O Pix desta loja ainda não está liberado. Fale com a loja.', 409, 'no_pix_route');
  return route;
}

/** O que a rota desta conta exige do comprador. O checkout e o painel usam para pedir. */
export async function pixNeeds(merchantId: string): Promise<PixNeeds> {
  return needsOf(await pixRouteFor(merchantId));
}

/** O mesmo, para um checkout criado pela API: a loja pode ter trocado de adquirente depois de abrir o pedido. */
export async function checkoutNeeds(checkoutId: string): Promise<PixNeeds> {
  const main = getPixProvider();
  return needsOf(main && resolveRoute(await readRoute(checkoutId, '(SELECT merchant_id FROM checkout_sessions WHERE id = ?)'), main));
}

/** Adquirente em uso, para mostrar no painel. `null` sem rota ou quando só existe uma para escolher. */
export async function activeAcquirer(merchantId: string): Promise<{ label: string; needsPayer: boolean; needsPhone: boolean } | null> {
  const { routes, current } = await routesFor(merchantId);
  return current && { label: routes.length > 1 ? current.label : '', needsPayer: current.needsPayer, needsPhone: current.needsPhone };
}

export interface PixRoute {
  /** Número da adquirente. O nome da instituição não sai do servidor. */
  id: string;
  label: string;
  needsPayer: boolean;
  needsPhone: boolean;
  /** Para onde vai quem não escolheu. Com a padrão desligada, passa a ser a próxima ligada. */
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

async function routesFor(merchantId: string) {
  const main = getPixProvider();
  if (!main) return { routes: [], current: null, paused: null };
  const row = await readRoute(merchantId);
  const list = parseList(row?.off);
  const granted = parseList(row?.granted);
  // A padrão desta conta é a primeira que ela pode usar: a da plataforma pode não estar liberada para ela.
  const own = usableRoutes(row, main)[0]?.name;
  const routes = allRoutes(parseOff(row?.off))
    .filter((r) => granted.includes(r.provider) && (r.on || !isNew(r.provider, list)))
    .map((r) => ({ ...r, isDefault: r.provider === own }));
  const using = resolveRoute(row, main)?.name;
  const current = routes.find((r) => r.provider === using) ?? null;
  const wanted = routes.find((r) => r.provider === row?.chosen) ?? routes.find((r) => r.provider === main.name) ?? current;
  return { routes, current, paused: wanted && !wanted.on ? wanted : null };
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

/** Adquirentes da plataforma, com a conversão de cada uma, a que está valendo e a que a conta usava antes de entrar em manutenção. */
export async function listPixRoutes(merchantId: string): Promise<{ routes: (PixRoute & { stats: PixRouteStats })[]; current: string | null; paused: string | null }> {
  const [{ routes, current, paused }, stats] = await Promise.all([routesFor(merchantId), routeStats(merchantId)]);
  // Só os campos que o vendedor pode ver: o nome da instituição e os totais da plataforma ficam no servidor.
  const pick = (provider: string): PixRouteStats => {
    const { rate, few, own, seconds } = stats.get(provider) ?? NO_STATS;
    return { rate, few, own, seconds };
  };
  return { routes: routes.map(({ provider, ...r }) => ({ ...r, stats: pick(provider) })), current: current?.id ?? null, paused: paused?.id ?? null };
}

export async function choosePixRoute(merchantId: string, id: string, actorId: string): Promise<void> {
  const { routes, current } = await routesFor(merchantId);
  const target = routes.find((r) => r.id === id && r.on);
  if (!target) throw new AppError('Esta adquirente não está disponível para a sua conta no momento.', 400, 'invalid_route');
  await db().run(
    `INSERT INTO merchant_pix_routes (merchant_id, provider, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(merchant_id) DO UPDATE SET provider = excluded.provider, updated_at = excluded.updated_at`,
    [merchantId, target.provider, nowIso()],
  );
  if (id !== current?.id) await audit({ merchantId, actorType: 'merchant', actorId, action: 'pix_route.changed', target: merchantId, details: { from: current?.provider, to: target.provider } });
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
    institution: names[r.provider] ? `${INSTITUTIONS[r.provider] ?? r.provider} (${names[r.provider]})` : INSTITUTIONS[r.provider] ?? r.provider,
    merchants: counts.find((c) => c.provider === r.provider)?.n ?? 0,
  }));
}

export type AcquirerHealth = PlatformRoute & {
  /** Últimos 30 dias, a mesma conta que o vendedor vê. */
  rate: number | null; paid: number; total: number; cents: number; few: boolean; low: boolean;
  /** Últimas 24 horas. */
  day: { paid: number; total: number };
};

/** A conversão de cada adquirente, para a equipe decidir se desliga alguma. */
export async function acquirerHealth(): Promise<AcquirerHealth[]> {
  const [routes, stats] = await Promise.all([platformPixRoutes(), routeStats('')]);
  return routes.map((r) => {
    const s = stats.get(r.provider);
    const rate = s?.rate ?? null;
    return { ...r, rate, paid: s?.paid ?? 0, total: s?.total ?? 0, cents: s?.cents ?? 0, few: s?.few ?? true, low: rate !== null && rate < LOW_RATE, day: s?.day ?? { paid: 0, total: 0 } };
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

/** Apelido de uma rota, só para a equipe. Vazio volta para o nome da instituição. */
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
  /** A principal escolhida, se ainda estiver liberada. */
  primary: string;
  /** Por onde o Pix está saindo agora. Vazio: a conta não gera Pix. */
  using: string;
}

function accountRoutes(row: RouteRow | undefined, options: RouteOption[]): AccountRoutes {
  const main = getPixProvider();
  const granted = parseList(row?.granted).filter((p) => options.some((o) => o.provider === p));
  return { granted, primary: row?.chosen && granted.includes(row.chosen) ? row.chosen : '', using: (main && resolveRoute(row, main)?.name) ?? '' };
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
  const [options, rows, off] = await Promise.all([
    routeOptions(),
    db().all<{ id: string; brand_name: string; email: string; status: string; chosen: string | null; granted: string | null }>(
      `SELECT m.id, m.brand_name, u.email, m.status, r.provider AS chosen, (SELECT group_concat(provider) FROM merchant_pix_grants g WHERE g.merchant_id = m.id) AS granted
         FROM merchants m JOIN users u ON u.id = m.user_id
         LEFT JOIN merchant_pix_routes r ON r.merchant_id = m.id
         LEFT JOIN merchant_controls c ON c.merchant_id = m.id
        WHERE c.closed_at IS NULL AND (? = '' OR LOWER(m.brand_name) LIKE LOWER(?) ESCAPE '\\' OR LOWER(u.email) LIKE LOWER(?) ESCAPE '\\')
        ORDER BY m.brand_name LIMIT 300`,
      [q, term, term],
    ),
    db().first<{ value: string }>('SELECT value FROM settings WHERE key = ?', [OFF_KEY]),
  ]);
  const accounts = rows.map((m) => ({ id: m.id, name: m.brand_name, email: m.email, status: m.status, ...accountRoutes({ chosen: m.chosen, granted: m.granted, off: off?.value ?? null }, options) }));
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
    await db().run(
      `INSERT INTO merchant_pix_routes (merchant_id, provider, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(merchant_id) DO UPDATE SET provider = excluded.provider, updated_at = excluded.updated_at`,
      [merchantId, main, now],
    );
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
