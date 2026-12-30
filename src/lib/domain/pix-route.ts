import { db } from '../db';
import { configuredProviders, getPixProvider, pixProviderNamed, providerNumber, type PixProvider } from '../providers';
import { addMinutes, AppError, nowIso } from '../util';
import { audit } from './audit';
import { setSetting } from './settings';

/**
 * Rota do Pix: por qual parceiro saem as cobranças de cada conta. Quem não escolhe usa a padrão (PIX_PROVIDER).
 * A cobrança já criada continua no parceiro em que nasceu, mesmo se a conta trocar de rota depois.
 */
const OFF_KEY = 'pix_routes_off';
/** Nome da instituição, só para o painel do administrador. */
const INSTITUTIONS: Record<string, string> = { efi: 'Efí', eleva: 'Eleva' };

/** O vendedor vê a adquirente pelo número, nunca pelo nome da instituição. */
const routeLabel = (name: string): string => `Adquirente ${providerNumber(name)}`;

const parseOff = (value: string | null | undefined): string[] => (value ?? '').split(',').filter(Boolean);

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

/** A escolha da conta. Uma rota desligada pela plataforma, ou sem chaves, volta para a padrão. */
function resolveRoute(row: RouteRow | undefined, main: PixProvider): PixProvider {
  if (!row?.chosen || row.chosen === main.name || parseOff(row.off).includes(row.chosen)) return main;
  return pixProviderNamed(row.chosen) ?? main;
}

/** Parceiro das cobranças novas desta conta, lido na hora: a troca vale também para links e produtos que já estavam ativos. */
export async function pixRouteFor(merchantId: string): Promise<PixProvider | null> {
  const main = getPixProvider();
  return main && resolveRoute(await readRoute(merchantId), main);
}

/** A rota desta conta exige e-mail e CPF ou CNPJ do comprador? O checkout e o painel usam para pedir os dois. */
export async function pixNeedsPayer(merchantId: string): Promise<boolean> {
  return !!(await pixRouteFor(merchantId))?.needsPayer;
}

/** O mesmo, para um checkout criado pela API: a loja pode ter trocado de adquirente depois de abrir o pedido. */
export async function checkoutNeedsPayer(checkoutId: string): Promise<boolean> {
  const main = getPixProvider();
  return !!main && !!resolveRoute(await readRoute(checkoutId, '(SELECT merchant_id FROM checkout_sessions WHERE id = ?)'), main).needsPayer;
}

/** Adquirente em uso, para mostrar no painel. `null` sem parceiro ou quando só existe uma para escolher. */
export async function activeAcquirer(merchantId: string): Promise<{ label: string; needsPayer: boolean } | null> {
  const { routes, current } = await routesFor(merchantId);
  return current && { label: routes.length > 1 ? current.label : '', needsPayer: current.needsPayer };
}

export interface PixRoute {
  /** Número da adquirente. O nome da instituição não sai do servidor. */
  id: string;
  label: string;
  needsPayer: boolean;
  isDefault: boolean;
}

/** Rotas com chaves configuradas, na ordem dos números. */
function allRoutes(): (PixRoute & { provider: string })[] {
  return configuredProviders()
    .map((p, i) => ({ id: String(providerNumber(p.name)), label: routeLabel(p.name), needsPayer: !!p.needsPayer, isDefault: i === 0, provider: p.name }))
    .sort((a, b) => Number(a.id) - Number(b.id));
}

async function routesFor(merchantId: string) {
  const all = allRoutes();
  if (!all.length) return { routes: [], current: null };
  const row = await readRoute(merchantId);
  const off = parseOff(row?.off);
  const routes = all.filter((r) => r.isDefault || !off.includes(r.provider));
  return { routes, current: routes.find((r) => r.provider === row?.chosen) ?? routes.find((r) => r.isDefault)! };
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

/** Conversão dos últimos 30 dias por parceiro. O Pix que ainda está no prazo para pagar não entra na conta. */
async function routeStats(merchantId: string): Promise<Map<string, PixRouteStats>> {
  const rows = await db().all<{ provider: string; total: number; paid: number; own_total: number; own_paid: number; seconds: number | null }>(
    `SELECT r.provider, COUNT(*) AS total, SUM(p.paid_at IS NOT NULL) AS paid,
            SUM(p.merchant_id = ?) AS own_total, SUM(p.merchant_id = ? AND p.paid_at IS NOT NULL) AS own_paid,
            AVG(CASE WHEN p.paid_at IS NOT NULL THEN (julianday(p.paid_at) - julianday(p.created_at)) * 86400 END) AS seconds
       FROM payment_provider_refs r JOIN payments p ON p.id = r.payment_id
      WHERE r.created_at >= ? AND NOT (p.status = 'pending' AND p.expires_at > ?)
      GROUP BY r.provider`,
    [merchantId, merchantId, addMinutes(-DAYS * 1440), nowIso()],
  );
  return new Map(rows.map((r) => [r.provider, { rate: r.paid / r.total, few: r.total < FEW, own: { paid: r.own_paid, total: r.own_total }, seconds: r.seconds }]));
}

const NO_STATS: PixRouteStats = { rate: null, few: true, own: { paid: 0, total: 0 }, seconds: null };

/** Adquirentes que esta conta pode escolher, com a conversão de cada uma, e a que está valendo. */
export async function listPixRoutes(merchantId: string): Promise<{ routes: (PixRoute & { stats: PixRouteStats })[]; current: string | null }> {
  const [{ routes, current }, stats] = await Promise.all([routesFor(merchantId), routeStats(merchantId)]);
  return { routes: routes.map(({ provider, ...r }) => ({ ...r, stats: stats.get(provider) ?? NO_STATS })), current: current?.id ?? null };
}

export async function choosePixRoute(merchantId: string, id: string, actorId: string): Promise<void> {
  const { routes, current } = await routesFor(merchantId);
  const target = routes.find((r) => r.id === id);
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

/** Visão da plataforma: cada adquirente, a instituição por trás, se está liberada e quantas contas a escolheram. */
export async function platformPixRoutes(): Promise<(PixRoute & { provider: string; institution: string; on: boolean; merchants: number })[]> {
  const all = allRoutes();
  if (!all.length) return [];
  const [setting, counts] = await Promise.all([
    db().first<{ value: string }>('SELECT value FROM settings WHERE key = ?', [OFF_KEY]),
    db().all<{ provider: string; n: number }>('SELECT provider, COUNT(*) AS n FROM merchant_pix_routes GROUP BY provider'),
  ]);
  const off = parseOff(setting?.value);
  return all.map((r) => ({
    ...r,
    institution: INSTITUTIONS[r.provider] ?? r.provider,
    on: r.isDefault || !off.includes(r.provider),
    merchants: counts.find((c) => c.provider === r.provider)?.n ?? 0,
  }));
}

/** Libera ou desliga uma adquirente para todas as contas. A padrão nunca é desligada: é para ela que as outras voltam. */
export async function setPixRouteOn(id: string, on: boolean, adminId: string): Promise<void> {
  const routes = await platformPixRoutes();
  const target = routes.find((r) => r.id === id);
  if (!target) throw new AppError('Adquirente não encontrada.', 404, 'not_found');
  if (target.isDefault) throw new AppError('A adquirente padrão não pode ser desligada.', 400, 'default_route');
  await setSetting(OFF_KEY, routes.filter((r) => (r.id === id ? !on : !r.on)).map((r) => r.provider).join(','));
  await audit({ merchantId: null, actorType: 'admin', actorId: adminId, action: on ? 'pix_route.enabled' : 'pix_route.disabled', target: target.provider });
}
