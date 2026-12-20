import { db } from '../db';
import { AppError, addMinutes, newId, nowIso, randomToken, signPayload } from '../util';
import { audit } from './audit';
import type { DeliveryRow, EndpointRow } from '../types';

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
    'SELECT COUNT(*) AS c FROM webhook_endpoints WHERE merchant_id = ? AND active = 1',
    [merchantId],
  );
  if ((count?.c ?? 0) >= 10) throw new AppError('Limite de 10 endpoints ativos por conta.');

  const id = newId('we');
  const secret = `whsec_${randomToken(24)}`;
  await db().run(
    'INSERT INTO webhook_endpoints (id, merchant_id, url, events, secret, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)',
    [id, merchantId, url, JSON.stringify(chosen), secret, nowIso()],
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

/** Cria entregas para todos os endpoints ativos que assinam o evento e tenta enviá-las. */
export async function emitEvent(merchantId: string, type: string, data: unknown, paymentId: string | null = null) {
  const endpoints = await db().all<EndpointRow>(
    'SELECT * FROM webhook_endpoints WHERE merchant_id = ? AND active = 1',
    [merchantId],
  );
  const targets = endpoints.filter((e) => (JSON.parse(e.events) as string[]).includes(type));
  if (targets.length === 0) return;

  const created: string[] = [];
  for (const endpoint of targets) {
    const deliveryId = newId('whd');
    const payload = JSON.stringify({ id: newId('evt'), object: 'event', type, created: nowIso(), data });
    const now = nowIso();
    await db().run(
      `INSERT INTO webhook_deliveries (id, endpoint_id, merchant_id, payment_id, event, payload, status, attempts, next_attempt_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?)`,
      [deliveryId, endpoint.id, merchantId, paymentId, type, payload, now, now],
    );
    created.push(deliveryId);
  }
  await Promise.allSettled(created.map((id) => deliverOne(id)));
}

export async function deliverOne(deliveryId: string): Promise<boolean> {
  const d = await db().first<DeliveryRow & { url: string; secret: string; active: number }>(
    `SELECT d.*, e.url, e.secret, e.active FROM webhook_deliveries d
     JOIN webhook_endpoints e ON e.id = d.endpoint_id WHERE d.id = ?`,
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
    const target = assertSafeWebhookUrl(d.url);
    const res = await fetch(target, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'user-agent': 'ChacalPay-Webhooks/1.0',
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
    if (!ok) error = `HTTP ${res.status}`;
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

/** Reprocessa entregas pendentes vencidas (chamado pelo cron). */
export async function retryDueDeliveries(limit = 50): Promise<number> {
  const due = await db().all<{ id: string }>(
    `SELECT id FROM webhook_deliveries WHERE status = 'pending' AND next_attempt_at <= ? ORDER BY next_attempt_at LIMIT ?`,
    [nowIso(), limit],
  );
  for (const d of due) await deliverOne(d.id);
  return due.length;
}

/** Reenvio manual de uma entrega (lojista ou API). */
export async function resendDelivery(merchantId: string, deliveryId: string): Promise<boolean> {
  const result = await db().run(
    `UPDATE webhook_deliveries SET status = 'pending', attempts = 0, next_attempt_at = ?, last_error = NULL
     WHERE id = ? AND merchant_id = ? AND status IN ('failed', 'pending')`,
    [nowIso(), deliveryId, merchantId],
  );
  if (result.changes === 0) throw new AppError('Entrega não encontrada ou já entregue.', 404, 'not_found');
  return deliverOne(deliveryId);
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
  if (f.event && (WEBHOOK_EVENTS as readonly string[]).includes(f.event)) {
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
