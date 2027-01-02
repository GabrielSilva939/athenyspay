import { db } from '../db';
import { seal } from '../vault';
import { AppError, addMinutes, newId, nowIso, randomToken, signPayload } from '../util';
import { runAfterResponse } from '../background';
import { audit } from './audit';
import type { DeliveryRow, EndpointRow } from '../types';
import { CAKTO_EVENTS, ORDER_EVENTS, loadOrderContext, orderBodies, orderData, orderEventFromLegacy, sampleBody, type OrderEvent } from './webhook-orders';
import { adapterBody, adapterRequest, appSampleBody, appsForEndpoints, bodySecret, withAppCreds } from './apps';

export const WEBHOOK_EVENTS = [
  'payment.created',
  'payment.paid',
  'payment.expired',
  'payment.refunded',
  'withdrawal.updated',
] as const;

const MAX_ATTEMPTS = 6;
/** Intervalo até a próxima tentativa, em minutos, após cada falha. */
const BACKOFF_MINUTES = [1, 5, 15, 60, 360];
const REQUEST_TIMEOUT_MS = 8_000;
/** Tempo reservado para quem está enviando. Se a função cair no meio, a entrega volta para a fila depois disso. */
const LEASE_MINUTES = 2;

function isPrivateHost(host: string): boolean {
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  const v4 = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const a = Number(v4[1]);
    const b = Number(v4[2]);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  if (host.includes(':')) {
    return host === '::1' || host === '::' || /^f[cd]/.test(host) || host.startsWith('fe80') || host.startsWith('::ffff:');
  }
  return false;
}

/** Mitiga SSRF: só aceita HTTPS público (HTTP/localhost apenas em desenvolvimento com flag explícita). */
export function assertSafeWebhookUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new AppError('URL de webhook inválida.');
  }
  const allowLocal = process.env.ALLOW_LOCAL_WEBHOOKS === 'true' && process.env.NODE_ENV !== 'production';
  if (url.protocol !== 'https:' && !(allowLocal && url.protocol === 'http:')) {
    throw new AppError('O webhook precisa usar HTTPS.');
  }
  if (url.username || url.password) throw new AppError('URL de webhook não pode conter credenciais.');
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!allowLocal && isPrivateHost(host)) {
    throw new AppError('Este endereço de webhook não é permitido (rede local ou privada).');
  }
  return url.toString();
}

export async function createEndpoint(merchantId: string, rawUrl: string, events: string[], actorId: string) {
  const url = assertSafeWebhookUrl(rawUrl);
  const chosen = [...new Set(events)].filter((e) => (WEBHOOK_EVENTS as readonly string[]).includes(e));
  if (chosen.length === 0) throw new AppError('Selecione pelo menos um evento.');
  const count = await db().first<{ c: number }>(
    'SELECT COUNT(*) AS c FROM webhook_endpoints WHERE merchant_id = ? AND active = 1 AND id <> ? AND id NOT IN (SELECT endpoint_id FROM app_integrations)',
    [merchantId, postbackId(merchantId)],
  );
  if ((count?.c ?? 0) >= 10) throw new AppError('Limite de 10 endpoints ativos por conta.');

  const id = newId('we');
  const secret = `whsec_${randomToken(24)}`;
  await db().run(
    'INSERT INTO webhook_endpoints (id, merchant_id, url, events, secret, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)',
    [id, merchantId, url, JSON.stringify(chosen), seal(secret, 'secret'), nowIso()],
  );
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'webhook.created', target: id, details: { url } });
  return { id, secret, url, events: chosen };
}

export async function deactivateEndpoint(merchantId: string, endpointId: string, actorId: string) {
  const result = await db().run('UPDATE webhook_endpoints SET active = 0 WHERE id = ? AND merchant_id = ?', [
    endpointId,
    merchantId,
  ]);
  if (result.changes === 0) throw new AppError('Endpoint não encontrado.', 404, 'not_found');
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'webhook.deactivated', target: endpointId });
}

/** Cria entregas para todos os endpoints ativos que assinam o evento e envia depois da resposta, sem atrasar o checkout. */
export async function emitEvent(merchantId: string, type: string, data: unknown, paymentId: string | null = null) {
  const endpoints = await db().all<EndpointRow>(
    'SELECT * FROM webhook_endpoints WHERE merchant_id = ? AND active = 1',
    [merchantId],
  );
  const settings = await settingsFor(endpoints.map((e) => e.id));
  const legacyTargets = endpoints.filter((e) => !settings.has(e.id) && (JSON.parse(e.events) as string[]).includes(type));
  const created: string[] = [];

  // Formato Cakto: { secret, event, data } com o pedido; individual (um por item) ou agrupado.
  const orderEvent = orderEventFromLegacy(type);
  const orderTargets = orderEvent && paymentId
    ? endpoints.filter((e) => settings.has(e.id) && (JSON.parse(e.events) as string[]).includes(orderEvent))
    : [];
  if (orderTargets.length && orderEvent && paymentId) {
    const ctx = await loadOrderContext(paymentId);
    const apps = await appsForEndpoints(orderTargets.map((e) => e.id));
    if (ctx) {
      for (const endpoint of orderTargets) {
        const cfg = settings.get(endpoint.id)!;
        if (cfg.productIds.length && (!ctx.productId || !cfg.productIds.includes(ctx.productId))) continue;
        const app = apps.get(endpoint.id);
        if (app && !app.app.url) {
          // UTMify, Memberkit, Cademí: a chamada é na API do app, com o pedido inteiro.
          const body = adapterBody(app.app, app.creds, orderEvent, ctx.items.map((i) => orderData(ctx, i)), false);
          if (body) created.push(await insertDelivery(endpoint.id, merchantId, paymentId, orderEvent, body));
          continue;
        }
        for (const raw of orderBodies(ctx, orderEvent, app ? bodySecret(app.app, app.creds, endpoint.secret) : endpoint.secret, cfg.mode)) {
          const body = app ? withAppCreds(raw, app.app, app.creds) : raw;
          created.push(await insertDelivery(endpoint.id, merchantId, paymentId, orderEvent, body));
        }
      }
    }
  }

  const legacyBody = () => JSON.stringify({ id: newId('evt'), object: 'event', type, created: nowIso(), data });
  for (const endpoint of legacyTargets) created.push(await insertDelivery(endpoint.id, merchantId, paymentId, type, legacyBody()));

  // Cobrança criada pela API com postback_url: o checkout parceiro (Zedy, Vega) recebe o aviso só dessa cobrança.
  if (paymentId && type.startsWith('payment.') && (await postbackUrlFor(paymentId))) {
    created.push(await insertDelivery(await postbackEndpoint(merchantId), merchantId, paymentId, type, legacyBody()));
  }
  if (created.length) await runAfterResponse(() => Promise.allSettled(created.map((id) => deliverOne(id))));
}

async function insertDelivery(endpointId: string, merchantId: string, paymentId: string | null, event: string, payload: string): Promise<string> {
  const id = newId('whd');
  const now = nowIso();
  await db().run(
    `INSERT INTO webhook_deliveries (id, endpoint_id, merchant_id, payment_id, event, payload, status, attempts, next_attempt_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?)`,
    [id, endpointId, merchantId, paymentId, event, seal(payload, 'payload'), addMinutes(LEASE_MINUTES), now],
  );
  return id;
}

/* ------------------------------------------------------------------ */
/* Aviso por cobrança (postback_url da API)                            */
/* ------------------------------------------------------------------ */

const postbackId = (merchantId: string) => `we_postback_${merchantId}`;

async function postbackUrlFor(paymentId: string): Promise<string | null> {
  const r = await db().first<{ url: string }>('SELECT url FROM payment_postbacks WHERE payment_id = ?', [paymentId]);
  return r?.url ?? null;
}

/** Endpoint interno que agrupa as entregas de postback_url da loja. Não aparece nas listas de webhooks. */
async function postbackEndpoint(merchantId: string): Promise<string> {
  const id = postbackId(merchantId);
  await db().run(
    `INSERT OR IGNORE INTO webhook_endpoints (id, merchant_id, url, events, secret, active, created_at) VALUES (?, ?, 'postback_url da cobrança', '[]', ?, 1, ?)`,
    [id, merchantId, seal(`whsec_${randomToken(24)}`, 'secret'), nowIso()],
  );
  return id;
}

/** Guarda o endereço que recebe os avisos de uma cobrança. Precisa ser gravado antes do evento payment.created. */
export async function savePostback(paymentId: string, merchantId: string, url: string): Promise<void> {
  await db().run('INSERT OR IGNORE INTO payment_postbacks (payment_id, merchant_id, url, created_at) VALUES (?, ?, ?, ?)', [
    paymentId,
    merchantId,
    url,
    nowIso(),
  ]);
}

/* ------------------------------------------------------------------ */
/* Webhooks no formato Cakto                                           */
/* ------------------------------------------------------------------ */

export type WebhookMode = 'individual' | 'grouped';
export type WebhookConfig = { name: string; productIds: string[]; mode: WebhookMode };

async function settingsFor(endpointIds: string[]): Promise<Map<string, WebhookConfig>> {
  const map = new Map<string, WebhookConfig>();
  if (!endpointIds.length) return map;
  const rows = await db().all<{ endpoint_id: string; name: string; product_ids: string; mode: WebhookMode }>(
    `SELECT endpoint_id, name, product_ids, mode FROM webhook_settings WHERE endpoint_id IN (${endpointIds.map(() => '?').join(',')})`,
    endpointIds,
  );
  for (const r of rows) map.set(r.endpoint_id, { name: r.name, productIds: JSON.parse(r.product_ids) as string[], mode: r.mode });
  return map;
}

export type WebhookInput = { name: string; url: string; events: string[]; productIds: string[]; mode: string; secret: string };

/** Cria um webhook como na Cakto: nome, URL, produtos, eventos, tipo de disparo e chave secreta. */
export async function createOrderWebhook(merchantId: string, input: WebhookInput, actorId: string) {
  const name = input.name.trim().slice(0, 60);
  if (!name) throw new AppError('Dê um nome ao webhook.');
  const url = assertSafeWebhookUrl(input.url);
  const valid = CAKTO_EVENTS.map((e) => e.id);
  const events = [...new Set(input.events)].filter((e) => valid.includes(e));
  if (events.length === 0) throw new AppError('Selecione pelo menos um evento.');
  const mode: WebhookMode = input.mode === 'grouped' ? 'grouped' : 'individual';
  const wanted = [...new Set(input.productIds.filter(Boolean))].slice(0, 100);
  const owned = wanted.length
    ? await db().all<{ id: string }>(
        `SELECT id FROM products WHERE merchant_id = ? AND id IN (${wanted.map(() => '?').join(',')})`,
        [merchantId, ...wanted],
      )
    : [];
  if (owned.length !== wanted.length) throw new AppError('Produto inválido no filtro do webhook.');
  const custom = input.secret.trim();
  if (custom && (custom.length < 16 || custom.length > 100 || /\s/.test(custom))) {
    throw new AppError('A chave secreta precisa ter de 16 a 100 caracteres, sem espaços. Deixe em branco para gerar uma.');
  }
  const count = await db().first<{ c: number }>(
    'SELECT COUNT(*) AS c FROM webhook_endpoints WHERE merchant_id = ? AND active = 1 AND id <> ? AND id NOT IN (SELECT endpoint_id FROM app_integrations)',
    [merchantId, postbackId(merchantId)],
  );
  if ((count?.c ?? 0) >= 10) throw new AppError('Limite de 10 webhooks ativos por conta.');

  const id = newId('we');
  const secret = custom || crypto.randomUUID();
  const now = nowIso();
  await db().run(
    'INSERT INTO webhook_endpoints (id, merchant_id, url, events, secret, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)',
    [id, merchantId, url, JSON.stringify(events), seal(secret, 'secret'), now],
  );
  await db().run('INSERT INTO webhook_settings (endpoint_id, name, product_ids, mode, created_at) VALUES (?, ?, ?, ?, ?)', [
    id,
    name,
    JSON.stringify(wanted),
    mode,
    now,
  ]);
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'webhook.created', target: id, details: { url, events, mode } });
  return { id, secret };
}

export type WebhookListItem = EndpointRow & { name: string | null; product_ids: string | null; mode: WebhookMode | null };

export async function listWebhooks(merchantId: string): Promise<WebhookListItem[]> {
  return db().all<WebhookListItem>(
    `SELECT e.*, s.name, s.product_ids, s.mode FROM webhook_endpoints e
     LEFT JOIN webhook_settings s ON s.endpoint_id = e.id
     WHERE e.merchant_id = ? AND e.active = 1 AND e.id <> ? AND e.id NOT IN (SELECT endpoint_id FROM app_integrations)
     ORDER BY e.created_at DESC`,
    [merchantId, postbackId(merchantId)],
  );
}

/** Envia um exemplo fixo do evento para a URL do webhook (não é uma venda real). */
export async function sendTestEvent(merchantId: string, endpointId: string, rawEvent: string): Promise<boolean> {
  const e = await db().first<EndpointRow>('SELECT * FROM webhook_endpoints WHERE id = ? AND merchant_id = ? AND active = 1', [endpointId, merchantId]);
  if (!e) throw new AppError('Webhook não encontrado.', 404, 'not_found');
  const cfg = (await settingsFor([e.id])).get(e.id);
  const event = (ORDER_EVENTS.find((x) => x.id === rawEvent)?.id ?? 'purchase_approved') as OrderEvent;
  const app = (await appsForEndpoints([e.id])).get(e.id);
  if (app) {
    const appBody = appSampleBody(app.app, app.creds, event, e.secret);
    if (!appBody) throw new AppError('Este app não usa esse evento.');
    return deliverTest(await insertDelivery(e.id, merchantId, null, event, appBody));
  }
  const body = cfg
    ? JSON.stringify(JSON.parse(sampleBody(event, e.secret, cfg.mode)))
    : JSON.stringify({ id: newId('evt'), object: 'event', type: 'test', created: nowIso(), data: { message: 'Evento de teste' } });
  return deliverTest(await insertDelivery(e.id, merchantId, null, cfg ? event : 'test', body));
}

/** O teste é enviado uma vez só: a venda de exemplo não entra na fila de reenvio. */
async function deliverTest(id: string): Promise<boolean> {
  const ok = await deliverOne(id);
  if (!ok) await db().run("UPDATE webhook_deliveries SET status = 'failed', next_attempt_at = NULL WHERE id = ? AND status = 'pending'", [id]);
  return ok;
}

/** Números das últimas 24 horas, como no topo da tela de Webhooks da Cakto. */
export async function deliveryStats24h(merchantId: string) {
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const rows = await db().all<{ status: string; n: number }>(
    'SELECT status, COUNT(*) AS n FROM webhook_deliveries WHERE merchant_id = ? AND created_at >= ? GROUP BY status',
    [merchantId, since],
  );
  const by = Object.fromEntries(rows.map((r) => [r.status, r.n])) as Record<string, number>;
  const delivered = by.delivered ?? 0;
  const pending = by.pending ?? 0;
  const failed = by.failed ?? 0;
  return { sent: delivered + pending + failed, delivered, pending, failed };
}

/** Motivo da recusa, com o começo da resposta do app (é ali que ele explica token errado, campo faltando etc.). */
async function failureReason(res: Response): Promise<string> {
  let text = '';
  try {
    text = (await res.text()).slice(0, 4000);
  } catch {
    /* sem corpo */
  }
  const clean = /^\s*</.test(text) ? '' : text.replace(/\s+/g, ' ').trim().slice(0, 240);
  return clean ? `HTTP ${res.status}: ${clean}` : `HTTP ${res.status}`;
}

export async function deliverOne(deliveryId: string): Promise<boolean> {
  const d = await db().first<DeliveryRow & { url: string; secret: string; active: number; order_format: string | null }>(
    `SELECT d.*, e.url, e.secret, e.active, s.endpoint_id AS order_format FROM webhook_deliveries d
     JOIN webhook_endpoints e ON e.id = d.endpoint_id
     LEFT JOIN webhook_settings s ON s.endpoint_id = e.id WHERE d.id = ?`,
    [deliveryId],
  );
  if (!d || d.status === 'delivered') return d?.status === 'delivered';
  if (!d.active) {
    await db().run("UPDATE webhook_deliveries SET status = 'failed', last_error = 'endpoint desativado', next_attempt_at = NULL WHERE id = ?", [d.id]);
    return false;
  }

  const attempt = d.attempts + 1;
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = signPayload(d.secret, timestamp, d.payload);
  let statusCode: number | null = null;
  let error: string | null = null;
  let ok = false;

  try {
    const app = (await appsForEndpoints([d.endpoint_id])).get(d.endpoint_id);
    const viaApi = app && !app.app.url ? adapterRequest(app.app, app.creds, d.url) : null;
    const postback = d.endpoint_id === postbackId(d.merchant_id) && d.payment_id ? await postbackUrlFor(d.payment_id) : null;
    const target = assertSafeWebhookUrl(viaApi?.url ?? postback ?? d.url);
    const res = await fetch(target, {
      method: 'POST',
      headers: viaApi
        ? viaApi.headers
        : d.order_format
        ? {
            'content-type': 'application/json',
            'user-agent': 'AthenysBot/1.0',
            'x-athenys-event': d.event,
            'x-athenys-delivery': d.id,
            'x-athenys-timestamp': String(timestamp),
            'x-athenys-signature': `v1=${signature}`,
          }
        : {
            'content-type': 'application/json',
            'user-agent': 'AthenysPay-Webhooks/1.0',
            'athenys-event': d.event,
            'athenys-delivery': d.id,
            'athenys-signature': `t=${timestamp},v1=${signature}`,
            // Nome antigo dos mesmos cabeçalhos: quem já integrou por eles continua recebendo.
            'chacalpay-event': d.event,
            'chacalpay-delivery': d.id,
            'chacalpay-signature': `t=${timestamp},v1=${signature}`,
          },
      body: d.payload,
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    statusCode = res.status;
    ok = res.status >= 200 && res.status < 300;
    if (!ok) error = await failureReason(res);
  } catch (err) {
    error = (err instanceof Error ? err.message : 'erro de rede').slice(0, 300);
  }

  if (ok) {
    await db().run(
      `UPDATE webhook_deliveries SET status = 'delivered', attempts = ?, last_status_code = ?, last_error = NULL,
         next_attempt_at = NULL, delivered_at = ? WHERE id = ?`,
      [attempt, statusCode, nowIso(), d.id],
    );
  } else {
    const exhausted = attempt >= MAX_ATTEMPTS;
    const delay = BACKOFF_MINUTES[Math.min(attempt - 1, BACKOFF_MINUTES.length - 1)];
    await db().run(
      `UPDATE webhook_deliveries SET status = ?, attempts = ?, last_status_code = ?, last_error = ?, next_attempt_at = ? WHERE id = ?`,
      [exhausted ? 'failed' : 'pending', attempt, statusCode, error, exhausted ? null : addMinutes(delay), d.id],
    );
  }
  return ok;
}

/** Reenvia entregas pendentes vencidas (cron e movimento do site). Cada entrega é reservada antes, para não sair em dobro. */
export async function retryDueDeliveries(limit = 50): Promise<number> {
  const due = await db().all<{ id: string }>(
    `SELECT id FROM webhook_deliveries WHERE status = 'pending' AND next_attempt_at <= ? ORDER BY next_attempt_at LIMIT ?`,
    [nowIso(), limit],
  );
  const sent = await Promise.all(
    due.map(async (d) => {
      const claim = await db().run("UPDATE webhook_deliveries SET next_attempt_at = ? WHERE id = ? AND status = 'pending' AND next_attempt_at <= ?", [
        addMinutes(LEASE_MINUTES),
        d.id,
        nowIso(),
      ]);
      if (claim.changes === 0) return 0;
      await deliverOne(d.id);
      return 1;
    }),
  );
  return sent.reduce<number>((a, b) => a + b, 0);
}

/** Reenvio manual de uma entrega (lojista ou API). */
export async function resendDelivery(merchantId: string, deliveryId: string): Promise<boolean> {
  const result = await db().run(
    `UPDATE webhook_deliveries SET status = 'pending', attempts = 0, next_attempt_at = ?, last_error = NULL
     WHERE id = ? AND merchant_id = ? AND status IN ('failed', 'pending')`,
    [addMinutes(LEASE_MINUTES), deliveryId, merchantId],
  );
  if (result.changes === 0) throw new AppError('Entrega não encontrada ou já entregue.', 404, 'not_found');
  const d = await db().first<{ payment_id: string | null }>('SELECT payment_id FROM webhook_deliveries WHERE id = ?', [deliveryId]);
  return d?.payment_id ? deliverOne(deliveryId) : deliverTest(deliveryId);
}

export type DeliveryFilter = {
  merchantId: string;
  status?: 'pending' | 'delivered' | 'failed' | '';
  event?: string;
  endpointId?: string;
  paymentId?: string;
  limit?: number;
};

/** Lista entregas do lojista com filtros opcionais (status, evento, endpoint, ID da cobrança). */
export async function listDeliveries(f: DeliveryFilter) {
  const where = ['d.merchant_id = ?'];
  const params: unknown[] = [f.merchantId];
  if (f.status) {
    where.push('d.status = ?');
    params.push(f.status);
  }
  if (f.event && ([...WEBHOOK_EVENTS, ...ORDER_EVENTS.map((e) => e.id), 'test'] as string[]).includes(f.event)) {
    where.push('d.event = ?');
    params.push(f.event);
  }
  if (f.endpointId) {
    where.push('d.endpoint_id = ?');
    params.push(f.endpointId);
  }
  if (f.paymentId) {
    where.push('d.payment_id = ?');
    params.push(f.paymentId.trim());
  }
  const limit = Math.min(Math.max(f.limit ?? 100, 1), 200);
  return db().all<DeliveryRow & { url: string }>(
    `SELECT d.*, e.url FROM webhook_deliveries d JOIN webhook_endpoints e ON e.id = d.endpoint_id
     WHERE ${where.join(' AND ')} ORDER BY d.created_at DESC LIMIT ${limit}`,
    params,
  );
}
