import { db } from '../db';
import { seal } from '../vault';
import { AppError, newId, nowIso } from '../util';
import { APPS, appById, appEvents, type AppDef } from '../apps-catalog';
import { audit } from './audit';
import { assertSafeWebhookUrl } from './webhooks';
import { ORDER_EVENTS, sampleBody, type OrderEvent } from './webhook-orders';

/**
 * Integrações > Apps (formato Cakto). Cada app é guardado como um webhook (webhook_endpoints + webhook_settings)
 * com uma linha em app_integrations que diz qual é o app e guarda as credenciais.
 * Apps com URL recebem o corpo { secret, event, data } da Cakto. UTMify, Memberkit, ActiveCampaign e Cademí
 * recebem uma chamada na API deles, montada aqui (adaptadores).
 */

const MAX_APPS = 30;

export type AppRow = {
  endpoint_id: string;
  app: string;
  credentials: string;
  name: string;
  url: string;
  events: string;
  product_ids: string;
  created_at: string;
};

export type Creds = Record<string, string>;

export type AppInput = { app: string; name: string; url: string; events: string[]; productIds: string[]; fields: Creds };

/** Endereço fixo mostrado na lista para os apps chamados pela API (sem credenciais na URL). */
function apiDisplayUrl(app: AppDef, creds: Creds): string {
  if (app.id === 'utmify') return 'https://api.utmify.com.br/api-credentials/orders';
  if (app.id === 'memberkit') return 'https://memberkit.com.br/api/v1/users';
  if (app.id === 'activecampaign') return `${apiOrigin(creds.api_url ?? '')}/api/3/contact/sync`;
  if (app.id === 'cademi') return `https://${cleanDomain(creds.domain ?? '')}/api/postback/custom`;
  throw new AppError('App sem URL própria.');
}

/** Só a origem da URL: aceita "https://conta.api-us1.com", com ou sem caminho e barra no fim. */
function apiOrigin(raw: string): string {
  const v = raw.trim();
  try {
    return new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`).origin;
  } catch {
    throw new AppError('URL da API inválida. Ex.: https://suaconta.api-us1.com');
  }
}

/** A Spedy confere o campo "secret" do corpo com a chave que o lojista colou nos dois lados. */
export function bodySecret(app: AppDef, creds: Creds, fallback: string): string {
  return app.id === 'spedy' && creds.secret ? creds.secret : fallback;
}

/** Apps com URL e credenciais próprias (TheMembers, Voxuy) recebem as credenciais junto do evento. */
export function withAppCreds(raw: string, app: AppDef, creds: Creds): string {
  if (app.id === 'spedy' || !Object.keys(creds).length) return raw;
  return JSON.stringify({ ...JSON.parse(raw), integration: { app: app.id, ...creds } });
}

function cleanDomain(raw: string): string {
  return raw.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
}

export async function createApp(merchantId: string, input: AppInput, actorId: string) {
  const app = appById(input.app);
  if (!app) throw new AppError('App desconhecido.');
  const name = input.name.trim().slice(0, 60);
  if (!name) throw new AppError('Dê um nome à integração.');

  const creds: Creds = {};
  for (const f of app.fields) {
    const v = (input.fields[f.key] ?? '').trim().slice(0, 300);
    if (f.required && !v) throw new AppError(`Preencha o campo "${f.label}".`);
    if (v) creds[f.key] = v;
  }
  if (app.id === 'cademi') {
    creds.domain = cleanDomain(creds.domain ?? '');
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(creds.domain)) throw new AppError('Domínio Cademí inválido. Ex.: suaescola.cademi.com.br');
  }
  if (app.id === 'memberkit' && creds.classroom_ids) {
    const ids = creds.classroom_ids.split(/[\s,;]+/).filter(Boolean);
    if (ids.some((i) => !/^\d+$/.test(i))) throw new AppError('Os IDs das turmas da Memberkit são números separados por vírgula.');
    creds.classroom_ids = ids.join(',');
  }
  if (app.id === 'memberkit' && creds.membership_level_id) {
    if (!/^\d+$/.test(creds.membership_level_id)) throw new AppError('O ID da assinatura da Memberkit é um número.');
    if (creds.classroom_ids) throw new AppError('Na Memberkit, escolha turmas ou assinatura, não as duas. Crie uma integração para cada.');
  }
  if (app.id === 'activecampaign' && creds.list_id && !/^\d+$/.test(creds.list_id)) throw new AppError('O ID da lista da ActiveCampaign é um número.');

  const url = app.url ? assertSafeWebhookUrl(input.url) : assertSafeWebhookUrl(apiDisplayUrl(app, creds));
  const events = appEvents(app, input.events);
  if (events.length === 0) throw new AppError('Selecione pelo menos um evento.');

  const wanted = [...new Set(input.productIds.filter(Boolean))].slice(0, 100);
  const owned = wanted.length
    ? await db().all<{ id: string }>(
        `SELECT id FROM products WHERE merchant_id = ? AND id IN (${wanted.map(() => '?').join(',')})`,
        [merchantId, ...wanted],
      )
    : [];
  if (owned.length !== wanted.length) throw new AppError('Produto inválido no filtro.');

  const count = await db().first<{ c: number }>(
    `SELECT COUNT(*) AS c FROM app_integrations a JOIN webhook_endpoints e ON e.id = a.endpoint_id
     WHERE a.merchant_id = ? AND e.active = 1`,
    [merchantId],
  );
  if ((count?.c ?? 0) >= MAX_APPS) throw new AppError(`Limite de ${MAX_APPS} apps ativos por conta.`);

  const id = newId('we');
  const secret = bodySecret(app, creds, crypto.randomUUID());
  const now = nowIso();
  // Apps chamados pela API recebem o pedido inteiro (com todos os itens) numa chamada só.
  const mode = app.url ? 'individual' : 'grouped';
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
  await db().run('INSERT INTO app_integrations (endpoint_id, merchant_id, app, credentials, created_at) VALUES (?, ?, ?, ?, ?)', [
    id,
    merchantId,
    app.id,
    seal(JSON.stringify(creds), 'credentials'),
    now,
  ]);
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'app.created', target: id, details: { app: app.id, events } });
  return { id };
}

export async function listApps(merchantId: string, appId?: string): Promise<AppRow[]> {
  return db().all<AppRow>(
    `SELECT a.endpoint_id, a.app, a.credentials, a.created_at, s.name, s.product_ids, e.url, e.events
     FROM app_integrations a
     JOIN webhook_endpoints e ON e.id = a.endpoint_id
     JOIN webhook_settings s ON s.endpoint_id = a.endpoint_id
     WHERE a.merchant_id = ? AND e.active = 1 ${appId ? 'AND a.app = ?' : ''}
     ORDER BY a.created_at DESC`,
    appId ? [merchantId, appId] : [merchantId],
  );
}

export async function countAppsByType(merchantId: string): Promise<Record<string, number>> {
  const rows = await db().all<{ app: string; n: number }>(
    `SELECT a.app, COUNT(*) AS n FROM app_integrations a JOIN webhook_endpoints e ON e.id = a.endpoint_id
     WHERE a.merchant_id = ? AND e.active = 1 GROUP BY a.app`,
    [merchantId],
  );
  return Object.fromEntries(rows.map((r) => [r.app, r.n]));
}

export async function removeApp(merchantId: string, endpointId: string, actorId: string) {
  const row = await db().first<{ app: string }>('SELECT app FROM app_integrations WHERE endpoint_id = ? AND merchant_id = ?', [
    endpointId,
    merchantId,
  ]);
  if (!row) throw new AppError('Integração não encontrada.', 404, 'not_found');
  await db().run('UPDATE webhook_endpoints SET active = 0 WHERE id = ? AND merchant_id = ?', [endpointId, merchantId]);
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'app.removed', target: endpointId, details: { app: row.app } });
}

/** Mapa endpoint → app e credenciais, para o envio dos eventos. */
export async function appsForEndpoints(endpointIds: string[]): Promise<Map<string, { app: AppDef; creds: Creds }>> {
  const map = new Map<string, { app: AppDef; creds: Creds }>();
  if (!endpointIds.length) return map;
  const rows = await db().all<{ endpoint_id: string; app: string; credentials: string }>(
    `SELECT endpoint_id, app, credentials FROM app_integrations WHERE endpoint_id IN (${endpointIds.map(() => '?').join(',')})`,
    endpointIds,
  );
  for (const r of rows) {
    const app = appById(r.app);
    if (app) map.set(r.endpoint_id, { app, creds: JSON.parse(r.credentials) as Creds });
  }
  return map;
}

/* ------------------------------------------------------------------ */
/* Adaptadores dos apps chamados pela API                              */
/* ------------------------------------------------------------------ */

type Item = Record<string, any>;

/** "2026-12-21 14:03:00" em UTC, formato que a UTMify pede. */
function utcStamp(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

const cents = (reais: unknown) => Math.round(Number(reais || 0) * 100);

const UTMIFY_STATUS: Partial<Record<string, string>> = {
  pix_gerado: 'waiting_payment',
  boleto_gerado: 'waiting_payment',
  picpay_gerado: 'waiting_payment',
  nubank_gerado: 'waiting_payment',
  purchase_approved: 'paid',
  purchase_refused: 'refused',
  refund: 'refunded',
  chargeback: 'chargedback',
};

function utmifyBody(event: string, items: Item[], isTest: boolean): string | null {
  const status = UTMIFY_STATUS[event];
  const main = items.find((i) => i.offer_type === 'main') ?? items[0];
  if (!status || !main) return null;
  const total = items.reduce((s, i) => s + cents(i.amount), 0);
  const fee = items.reduce((s, i) => s + cents(i.fees), 0);
  return JSON.stringify({
    orderId: main.id,
    platform: 'AthenysPay',
    paymentMethod: 'pix',
    status,
    createdAt: utcStamp(main.createdAt),
    approvedDate: utcStamp(main.paidAt),
    refundedAt: utcStamp(main.refundedAt),
    customer: {
      name: main.customer?.name ?? '',
      email: main.customer?.email ?? '',
      phone: main.customer?.phone ?? null,
      document: main.customer?.docNumber ?? null,
      country: 'BR',
      ip: null,
    },
    products: items.map((i) => ({
      id: i.product?.id ?? i.id,
      name: i.product?.name ?? 'Produto',
      planId: i.offer?.id ?? null,
      planName: i.offer?.name ?? null,
      quantity: 1,
      priceInCents: cents(i.amount),
    })),
    trackingParameters: {
      src: main.src ?? null,
      sck: main.sck ?? null,
      utm_source: main.utm_source ?? null,
      utm_campaign: main.utm_campaign ?? null,
      utm_medium: main.utm_medium ?? null,
      utm_content: main.utm_content ?? null,
      utm_term: main.utm_term ?? null,
    },
    commission: { totalPriceInCents: total, gatewayFeeInCents: fee, userCommissionInCents: Math.max(total - fee, 0) },
    isTest,
  });
}

function memberkitBody(event: string, items: Item[], creds: Creds): string | null {
  const main = items.find((i) => i.offer_type === 'main') ?? items[0];
  if (!main || !['purchase_approved', 'refund', 'chargeback'].includes(event)) return null;
  if (!main.customer?.email) return null;
  const classrooms = (creds.classroom_ids ?? '').split(',').filter(Boolean).map(Number);
  const phone = String(main.customer.phone ?? '').replace(/^55(?=\d{10,11}$)/, '');
  // Sem `blocked`: ele bane o aluno da escola inteira. No reembolso, só o acesso comprado fica inativo.
  return JSON.stringify({
    full_name: main.customer.name ?? '',
    email: main.customer.email,
    status: event === 'purchase_approved' ? 'active' : 'inactive',
    ...(main.customer.docNumber ? { cpf_cnpj: main.customer.docNumber } : {}),
    ...(phone.length >= 10 ? { phone_local_code: phone.slice(0, 2), phone_number: phone.slice(2) } : {}),
    ...(classrooms.length ? { classroom_ids: classrooms } : creds.membership_level_id ? { membership_level_id: Number(creds.membership_level_id) } : {}),
  });
}

/** ActiveCampaign: cria ou atualiza o contato e marca com o evento e o produto, para disparar as automações por tag. */
function activeCampaignBody(event: string, items: Item[], creds: Creds): string | null {
  const main = items.find((i) => i.offer_type === 'main') ?? items[0];
  const label = ORDER_EVENTS.find((e) => e.id === event)?.label;
  if (!main?.customer?.email || !label) return null;
  const [firstName, ...rest] = String(main.customer.name ?? '').trim().split(/\s+/);
  const product = String(main.product?.name ?? '').replace(/[,\s]+/g, ' ').trim();
  const subscribe = event === 'purchase_approved' || event === 'pix_gerado';
  return JSON.stringify({
    contact: {
      email: main.customer.email,
      firstName: firstName ?? '',
      lastName: rest.join(' '),
      ...(main.customer.phone ? { phone: `+${main.customer.phone}` } : {}),
      tags: [`Athenys - ${label}`, ...(product ? [`Athenys - ${label} - ${product}`.slice(0, 250)] : [])],
      ...(creds.list_id && subscribe ? { lists: [{ list: Number(creds.list_id) }] } : {}),
    },
  });
}

function cademiBody(event: string, items: Item[], creds: Creds): string | null {
  const main = items.find((i) => i.offer_type === 'main') ?? items[0];
  if (!main || !['purchase_approved', 'refund', 'chargeback'].includes(event)) return null;
  return JSON.stringify({
    token: creds.token,
    codigo: main.refId ?? main.id,
    status: event === 'purchase_approved' ? 'aprovado' : event === 'chargeback' ? 'disputa' : 'cancelado',
    produto_id: main.product?.id ?? '',
    produto_nome: main.product?.name ?? '',
    valor: items.reduce((s, i) => s + Number(i.amount || 0), 0).toFixed(2),
    cliente_nome: main.customer?.name ?? '',
    cliente_email: main.customer?.email ?? '',
    cliente_doc: main.customer?.docNumber ?? '',
    cliente_celular: main.customer?.phone ?? '',
  });
}

/** Corpo da chamada para um app chamado pela API, ou null quando o app não usa esse evento. */
export function adapterBody(app: AppDef, creds: Creds, event: string, items: Item[], isTest = false): string | null {
  if (app.id === 'utmify') return utmifyBody(event, items, isTest);
  if (app.id === 'memberkit') return memberkitBody(event, items, creds);
  if (app.id === 'cademi') return cademiBody(event, items, creds);
  if (app.id === 'activecampaign') return activeCampaignBody(event, items, creds);
  return null;
}

/** URL e cabeçalhos da chamada (as credenciais entram aqui, nunca na URL guardada). */
export function adapterRequest(app: AppDef, creds: Creds, storedUrl = ''): { url: string; headers: Record<string, string> } | null {
  const base = { 'content-type': 'application/json', 'user-agent': 'AthenysBot/1.0' };
  if (app.id === 'utmify') return { url: apiDisplayUrl(app, creds), headers: { ...base, 'x-api-token': creds.api_token ?? '' } };
  if (app.id === 'memberkit') {
    return { url: `${apiDisplayUrl(app, creds)}?api_key=${encodeURIComponent(creds.api_key ?? '')}`, headers: base };
  }
  if (app.id === 'activecampaign') {
    // Integrações antigas não têm api_url: usa a origem da URL que o lojista colou.
    return { url: apiDisplayUrl(app, { api_url: creds.api_url ?? storedUrl }), headers: { ...base, 'api-token': creds.api_key ?? '' } };
  }
  if (app.id === 'cademi') return { url: apiDisplayUrl(app, creds), headers: { ...base, authorization: creds.api_key ?? '' } };
  return null;
}

/** Corpo do evento de teste do app, com a venda de exemplo (não é uma venda real). */
export function appSampleBody(app: AppDef, creds: Creds, event: string, secret: string): string | null {
  const parsed = JSON.parse(sampleBody(event as OrderEvent, bodySecret(app, creds, secret), app.url ? 'individual' : 'grouped')) as { data: Item | Item[] };
  if (app.url) return withAppCreds(JSON.stringify(parsed), app, creds);
  const items = Array.isArray(parsed.data) ? parsed.data : [parsed.data];
  return adapterBody(app, creds, event, items, true);
}

export type AppDelivery = { id: string; endpoint_id: string; event: string; status: string; last_error: string | null; attempts: number; created_at: string };

/** Últimos envios das integrações de um app, com o motivo quando falhou. */
export async function recentAppDeliveries(merchantId: string, appId: string, limit = 10): Promise<AppDelivery[]> {
  return db().all<AppDelivery>(
    `SELECT d.id, d.endpoint_id, d.event, d.status, d.last_error, d.attempts, d.created_at
     FROM webhook_deliveries d JOIN app_integrations a ON a.endpoint_id = d.endpoint_id
     JOIN webhook_endpoints e ON e.id = d.endpoint_id
     WHERE d.merchant_id = ? AND a.app = ? AND e.active = 1 ORDER BY d.created_at DESC LIMIT ?`,
    [merchantId, appId, limit],
  );
}

export { APPS };
