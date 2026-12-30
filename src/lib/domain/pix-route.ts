import { db } from '../db';
import { configuredProviders, getPixProvider, pixProviderNamed, type PixProvider } from '../providers';
import { AppError, nowIso } from '../util';
import { audit } from './audit';
import { setSetting } from './settings';

/**
 * Rota do Pix: por qual parceiro saem as cobranças de cada conta. Quem não escolhe usa a padrão (PIX_PROVIDER).
 * A cobrança já criada continua no parceiro em que nasceu, mesmo se a conta trocar de rota depois.
 */
const OFF_KEY = 'pix_routes_off';
const LABELS: Record<string, string> = { efi: 'Efí', eleva: 'Eleva' };

export const routeLabel = (name: string): string => LABELS[name] ?? name;

const parseOff = (value: string | null | undefined): string[] => (value ?? '').split(',').filter(Boolean);

interface RouteRow {
  chosen: string | null;
  off: string | null;
}

function readRoute(merchantId: string): Promise<RouteRow | undefined> {
  return db().first<RouteRow>(
    `SELECT (SELECT provider FROM merchant_pix_routes WHERE merchant_id = ?) AS chosen, (SELECT value FROM settings WHERE key = ?) AS off`,
    [merchantId, OFF_KEY],
  );
}

/**
 * Parceiro das cobranças novas desta conta. Uma rota desligada pela plataforma, ou sem chaves, volta para a padrão.
 * `payerKnown: false` (falta o e-mail ou o CPF que a rota exige) também volta: melhor vender pela padrão que perder a venda.
 */
export async function pixRouteFor(merchantId: string, payerKnown = true): Promise<PixProvider | null> {
  const main = getPixProvider();
  if (!main) return null;
  const row = await readRoute(merchantId);
  if (!row?.chosen || row.chosen === main.name || parseOff(row.off).includes(row.chosen)) return main;
  const chosen = pixProviderNamed(row.chosen);
  return chosen && (payerKnown || !chosen.needsPayer) ? chosen : main;
}

/** A rota desta conta exige e-mail e CPF ou CNPJ do comprador? O checkout usa para pedir os dois. */
export async function pixNeedsPayer(merchantId: string): Promise<boolean> {
  return !!(await pixRouteFor(merchantId))?.needsPayer;
}

export interface PixRoute {
  id: string;
  label: string;
  needsPayer: boolean;
  isDefault: boolean;
}

const asRoute = (p: PixProvider, i: number): PixRoute => ({ id: p.name, label: routeLabel(p.name), needsPayer: !!p.needsPayer, isDefault: i === 0 });

/** Rotas que esta conta pode escolher e a que está valendo. */
export async function listPixRoutes(merchantId: string): Promise<{ routes: PixRoute[]; current: string | null }> {
  const all = configuredProviders();
  if (!all.length) return { routes: [], current: null };
  const row = await readRoute(merchantId);
  const off = parseOff(row?.off);
  const routes = all.map(asRoute).filter((r) => r.isDefault || !off.includes(r.id));
  return { routes, current: routes.find((r) => r.id === row?.chosen)?.id ?? routes[0].id };
}

export async function choosePixRoute(merchantId: string, route: string, actorId: string): Promise<void> {
  const { routes, current } = await listPixRoutes(merchantId);
  if (!routes.some((r) => r.id === route)) throw new AppError('Esta rota não está disponível no momento.', 400, 'invalid_route');
  await db().run(
    `INSERT INTO merchant_pix_routes (merchant_id, provider, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(merchant_id) DO UPDATE SET provider = excluded.provider, updated_at = excluded.updated_at`,
    [merchantId, route, nowIso()],
  );
  if (route !== current) await audit({ merchantId, actorType: 'merchant', actorId, action: 'pix_route.changed', target: merchantId, details: { from: current, to: route } });
}

/** Nome da rota em que uma cobrança nasceu. `null` quando ela não passou por parceiro. */
export async function routeOfPayment(paymentId: string): Promise<string | null> {
  const r = await db().first<{ provider: string }>('SELECT provider FROM payment_provider_refs WHERE payment_id = ?', [paymentId]);
  return r ? routeLabel(r.provider) : null;
}

/** Visão da plataforma: cada rota, se está liberada e quantas contas a escolheram. */
export async function platformPixRoutes(): Promise<(PixRoute & { on: boolean; merchants: number })[]> {
  const all = configuredProviders();
  if (!all.length) return [];
  const [setting, counts] = await Promise.all([
    db().first<{ value: string }>('SELECT value FROM settings WHERE key = ?', [OFF_KEY]),
    db().all<{ provider: string; n: number }>('SELECT provider, COUNT(*) AS n FROM merchant_pix_routes GROUP BY provider'),
  ]);
  const off = parseOff(setting?.value);
  return all.map(asRoute).map((r) => ({ ...r, on: r.isDefault || !off.includes(r.id), merchants: counts.find((c) => c.provider === r.id)?.n ?? 0 }));
}

/** Libera ou desliga uma rota para todas as contas. A padrão nunca é desligada: é para ela que as outras voltam. */
export async function setPixRouteOn(route: string, on: boolean, adminId: string): Promise<void> {
  const routes = await platformPixRoutes();
  const target = routes.find((r) => r.id === route);
  if (!target) throw new AppError('Rota não encontrada.', 404, 'not_found');
  if (target.isDefault) throw new AppError('A rota padrão não pode ser desligada.', 400, 'default_route');
  await setSetting(OFF_KEY, routes.filter((r) => (r.id === route ? !on : !r.on)).map((r) => r.id).join(','));
  await audit({ merchantId: null, actorType: 'admin', actorId: adminId, action: on ? 'pix_route.enabled' : 'pix_route.disabled', target: route });
}
