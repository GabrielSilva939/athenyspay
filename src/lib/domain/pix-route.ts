import { db } from '../db';
import { configuredProviders, getPixProvider, pixProviderNamed, providerNumber, type PixProvider } from '../providers';
import { addMinutes, AppError, nowIso } from '../util';
import { audit } from './audit';
import { setSetting } from './settings';

/**
 * Rota do Pix: por qual parceiro saem as cobranças de cada conta. Quem não escolhe usa a padrão (PIX_PROVIDER).
 * A equipe pode desligar qualquer uma, até a padrão: quem estava nela passa na hora para a próxima ligada e volta quando ela for religada.
 * A cobrança já criada continua no parceiro em que nasceu, mesmo se a conta trocar de rota depois.
 */
const OFF_KEY = 'pix_routes_off';
/** Nome da instituição, só para o painel do administrador. */
const INSTITUTIONS: Record<string, string> = { efi: 'Efí', eleva: 'Eleva', medusa: 'Medusa', asaas: 'Asaas' };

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
  off: string | null;
}

/** `owner`: a consulta que diz de qual conta é o `id`. Por padrão, o próprio `id` já é o da conta. */
function readRoute(id: string, owner = '?'): Promise<RouteRow | undefined> {
  return db().first<RouteRow>(
    `SELECT (SELECT provider FROM merchant_pix_routes WHERE merchant_id = ${owner}) AS chosen, (SELECT value FROM settings WHERE key = ?) AS off`,
    [id, OFF_KEY],
  );
}

/** Para onde vai quem não escolheu, ou escolheu uma desligada: a padrão ou, com ela desligada, a primeira que estiver ligada. */
function fallbackRoute(main: PixProvider, off: string[]): PixProvider {
  if (!off.includes(main.name)) return main;
  return configuredProviders().find((p) => !off.includes(p.name)) ?? main;
}

/** A escolha da conta. Uma rota desligada pela plataforma, ou sem chaves, não vale. */
function resolveRoute(row: RouteRow | undefined, main: PixProvider): PixProvider {
  const off = parseOff(row?.off);
  const chosen = row?.chosen && !off.includes(row.chosen) ? pixProviderNamed(row.chosen) : null;
  return chosen ?? fallbackRoute(main, off);
}

/**
 * Parceiro das cobranças novas desta conta, lido na hora: a troca vale também para links e produtos que já estavam ativos.
 * `missing`: o que uma venda pela API não trouxe do comprador. Se a rota exige, usa outra ligada que não exija, quando houver.
 */
export async function pixRouteFor(merchantId: string, missing: PixNeeds = NOTHING): Promise<PixProvider | null> {
  const main = getPixProvider();
  if (!main) return null;
  const row = await readRoute(merchantId);
  const route = resolveRoute(row, main);
  const lacks = (p: PixProvider) => (missing.payer && !!p.needsPayer) || (missing.phone && !!p.needsPhone);
  if (!lacks(route)) return route;
  const off = parseOff(row?.off);
  return configuredProviders().find((p) => !lacks(p) && !off.includes(p.name)) ?? route;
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

/** Adquirente em uso, para mostrar no painel. `null` sem parceiro ou quando só existe uma para escolher. */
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
  const routes = allRoutes(parseOff(row?.off)).filter((r) => r.on || !isNew(r.provider, list));
  const current = routes.find((r) => r.on && r.provider === row?.chosen) ?? routes.find((r) => r.isDefault)!;
  const wanted = routes.find((r) => r.provider === row?.chosen) ?? routes.find((r) => r.provider === main.name) ?? current;
  return { routes, current, paused: wanted.on ? null : wanted };
}

/** A adquirente desta conta está em manutenção? Diz qual é e por onde o Pix está saindo enquanto isso. */
export async function pausedAcquirer(merchantId: string): Promise<{ label: string; using: string } | null> {
  const { current, paused } = await routesFor(merchantId);
  return paused && current && { label: paused.label, using: current.label };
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
  if (!target) throw new AppError('Esta adquirente não está disponível no momento.', 400, 'invalid_route');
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

export type PlatformRoute = PixRoute & { provider: string; institution: string; merchants: number; isNew: boolean };

/** Visão da plataforma: cada adquirente, a instituição por trás, se está ligada e quantas contas a escolheram. */
export async function platformPixRoutes(): Promise<PlatformRoute[]> {
  if (!getPixProvider()) return [];
  const [setting, counts] = await Promise.all([
    db().first<{ value: string }>('SELECT value FROM settings WHERE key = ?', [OFF_KEY]),
    db().all<{ provider: string; n: number }>('SELECT provider, COUNT(*) AS n FROM merchant_pix_routes GROUP BY provider'),
  ]);
  const list = parseList(setting?.value);
  return allRoutes(parseOff(setting?.value)).map((r) => ({
    ...r,
    isNew: !r.on && isNew(r.provider, list),
    institution: INSTITUTIONS[r.provider] ?? r.provider,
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
