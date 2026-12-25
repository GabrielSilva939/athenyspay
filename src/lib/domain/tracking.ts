import { db } from '../db';
import { AppError, newId, nowIso, parseBRL, sha256 } from '../util';
import { audit } from './audit';

/**
 * Rastreamento próprio da Athenys: UTMs das visitas e das vendas, gasto com anúncios,
 * relatório por origem/campanha/conjunto/anúncio e envio das vendas para a API de Conversões da Meta.
 * Segue a convenção de UTMs mais usada no mercado (a mesma da UTMify):
 *   utm_source=FB, utm_campaign={{campaign.name}}|{{campaign.id}}, utm_medium={{adset.name}}|{{adset.id}},
 *   utm_content={{ad.name}}|{{ad.id}}, utm_term={{placement}}
 */

export const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const;
export type UtmKey = (typeof UTM_KEYS)[number];
export type Utms = Partial<Record<UtmKey, string>>;

export const META_UTM_PARAMS =
  'utm_source=FB&utm_campaign={{campaign.name}}|{{campaign.id}}&utm_medium={{adset.name}}|{{adset.id}}&utm_content={{ad.name}}|{{ad.id}}&utm_term={{placement}}';

const clean = (v: unknown, max = 200): string | null => {
  if (typeof v !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const t = v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
  return t || null;
};

export function cleanUtms(raw: Record<string, unknown>): Utms {
  const out: Utms = {};
  for (const k of UTM_KEYS) {
    const v = clean(raw[k]);
    if (v) out[k] = v;
  }
  return out;
}

/** Nome legível de um valor no formato "nome|id" (o id fica só para agrupar). */
export function utmLabel(v: string | null): string {
  if (!v) return 'Sem UTM (direto)';
  const [name] = v.split('|');
  return name.trim() || v;
}

/* ------------------------------------------------------------------ */
/* Visitas e vendas                                                    */
/* ------------------------------------------------------------------ */

const VISIT_WINDOW_MS = 30 * 60_000;

/** Conta uma visita ao checkout (no máximo uma por visitante e link a cada 30 minutos). */
export async function recordVisit(linkId: string, visitorId: string, utms: Utms, device: string | null): Promise<boolean> {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(visitorId)) throw new AppError('Visitante inválido.', 400, 'invalid_visitor');
  const link = await db().first<{ merchant_id: string }>('SELECT merchant_id FROM payment_links WHERE id = ? AND active = 1', [linkId]);
  if (!link) throw new AppError('Checkout não encontrado.', 404, 'not_found');
  const since = new Date(Date.now() - VISIT_WINDOW_MS).toISOString();
  const recent = await db().first<{ id: string }>(
    'SELECT id FROM tracking_visits WHERE visitor_id = ? AND link_id = ? AND created_at >= ? LIMIT 1',
    [visitorId, linkId, since],
  );
  if (recent) return false;
  await db().run(
    `INSERT INTO tracking_visits (id, merchant_id, link_id, visitor_id, utm_source, utm_medium, utm_campaign, utm_content, utm_term, device, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      newId('vis'),
      link.merchant_id,
      linkId,
      visitorId,
      utms.utm_source ?? null,
      utms.utm_medium ?? null,
      utms.utm_campaign ?? null,
      utms.utm_content ?? null,
      utms.utm_term ?? null,
      device === 'mobile' || device === 'desktop' ? device : null,
      nowIso(),
    ],
  );
  return true;
}

export type SaleTracking = Utms & {
  visitorId?: string | null;
  src?: string | null;
  sck?: string | null;
  fbc?: string | null;
  fbp?: string | null;
  clientIp?: string | null;
  userAgent?: string | null;
  pageUrl?: string | null;
};

/** Lê os campos de rastreamento que o checkout envia junto com o formulário. */
export function trackingFromForm(fd: FormData): SaleTracking {
  const get = (k: string) => fd.get(k);
  const fbclid = clean(get('fbclid'), 500);
  let fbc = clean(get('fbc'), 600);
  // Sem o cookie _fbc, monta o fbc a partir do fbclid, como a Meta orienta.
  if (!fbc && fbclid) fbc = `fb.1.${Date.now()}.${fbclid}`;
  const vid = clean(get('visitor'), 64);
  return {
    ...cleanUtms(Object.fromEntries(UTM_KEYS.map((k) => [k, get(k)]))),
    visitorId: vid && /^[A-Za-z0-9_-]{8,64}$/.test(vid) ? vid : null,
    src: clean(get('src')),
    sck: clean(get('sck')),
    fbc,
    fbp: clean(get('fbp'), 200),
    pageUrl: clean(get('page_url'), 1000),
  };
}

export async function savePaymentTracking(paymentId: string, merchantId: string, t: SaleTracking): Promise<void> {
  await db().run(
    `INSERT INTO payment_tracking (payment_id, merchant_id, visitor_id, utm_source, utm_medium, utm_campaign, utm_content, utm_term,
       src, sck, fbc, fbp, client_ip, user_agent, page_url, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(payment_id) DO NOTHING`,
    [
      paymentId,
      merchantId,
      t.visitorId ?? null,
      t.utm_source ?? null,
      t.utm_medium ?? null,
      t.utm_campaign ?? null,
      t.utm_content ?? null,
      t.utm_term ?? null,
      t.src ?? null,
      t.sck ?? null,
      t.fbc ?? null,
      t.fbp ?? null,
      clean(t.clientIp, 64),
      clean(t.userAgent, 400),
      t.pageUrl ?? null,
      nowIso(),
    ],
  );
}

/* ------------------------------------------------------------------ */
/* Gasto com anúncios                                                  */
/* ------------------------------------------------------------------ */

export async function addAdSpend(merchantId: string, input: { day: string; source: string; campaign: string; amount: string }, actorId: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.day)) throw new AppError('Informe a data do gasto.');
  const amount = parseBRL(input.amount);
  if (!amount || amount <= 0) throw new AppError('Informe o valor gasto.');
  if (amount > 100_000_000) throw new AppError('Valor alto demais.');
  const id = newId('spd');
  await db().run(
    'INSERT INTO ad_spend (id, merchant_id, day, utm_source, utm_campaign, amount_cents, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [id, merchantId, input.day, clean(input.source, 100), clean(input.campaign), amount, nowIso()],
  );
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'tracking.spend_added', target: id });
  return id;
}

export async function removeAdSpend(merchantId: string, id: string, actorId: string) {
  const r = await db().run('DELETE FROM ad_spend WHERE id = ? AND merchant_id = ?', [id, merchantId]);
  if (r.changes === 0) throw new AppError('Lançamento não encontrado.', 404, 'not_found');
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'tracking.spend_removed', target: id });
}

export async function listAdSpend(merchantId: string, fromDay: string, toDay: string) {
  return db().all<{ id: string; day: string; utm_source: string | null; utm_campaign: string | null; amount_cents: number }>(
    'SELECT id, day, utm_source, utm_campaign, amount_cents FROM ad_spend WHERE merchant_id = ? AND day >= ? AND day <= ? ORDER BY day DESC, created_at DESC',
    [merchantId, fromDay, toDay],
  );
}

/* ------------------------------------------------------------------ */
/* Relatório                                                           */
/* ------------------------------------------------------------------ */

export const LEVELS = {
  source: { col: 'utm_source', label: 'Origem' },
  campaign: { col: 'utm_campaign', label: 'Campanha' },
  adset: { col: 'utm_medium', label: 'Conjunto' },
  ad: { col: 'utm_content', label: 'Anúncio' },
  placement: { col: 'utm_term', label: 'Posicionamento' },
} as const;
export type Level = keyof typeof LEVELS;

export type ReportFilter = { merchantId: string; from: string; to: string; productId?: string | null };

export type ReportRow = {
  key: string | null;
  label: string;
  visits: number;
  pix: number;
  sales: number;
  revenueCents: number;
  netCents: number;
  spendCents: number;
};

async function linkIdsForProduct(productId: string): Promise<string[]> {
  const rows = await db().all<{ id: string }>(
    'SELECT link_id AS id FROM products WHERE id = ? UNION SELECT link_id AS id FROM product_offers WHERE product_id = ?',
    [productId, productId],
  );
  return rows.map((r) => r.id);
}

/** Números gerais e a tabela do nível escolhido (origem, campanha, conjunto, anúncio ou posicionamento). */
export async function trackingReport(f: ReportFilter, level: Level) {
  const col = LEVELS[level].col;
  const links = f.productId ? await linkIdsForProduct(f.productId) : null;
  const linkFilter = links ? (links.length ? ` AND x.link IN (${links.map(() => '?').join(',')})` : ' AND 1 = 0') : '';
  const linkParams = links ?? [];

  const sales = await db().all<{ k: string | null; status: string; n: number; amount: number; fee: number }>(
    `SELECT x.k, x.status, COUNT(*) AS n, SUM(x.amount_cents) AS amount, SUM(x.fee_cents) AS fee FROM (
       SELECT t.${col} AS k, p.status, p.amount_cents, p.fee_cents, p.payment_link_id AS link
       FROM payments p LEFT JOIN payment_tracking t ON t.payment_id = p.id
       WHERE p.merchant_id = ? AND p.created_at >= ? AND p.created_at <= ?
     ) x WHERE 1 = 1${linkFilter} GROUP BY x.k, x.status`,
    [f.merchantId, f.from, f.to, ...linkParams],
  );
  const visits = await db().all<{ k: string | null; n: number }>(
    `SELECT x.k, COUNT(*) AS n FROM (
       SELECT v.${col} AS k, v.link_id AS link FROM tracking_visits v
       WHERE v.merchant_id = ? AND v.created_at >= ? AND v.created_at <= ?
     ) x WHERE 1 = 1${linkFilter} GROUP BY x.k`,
    [f.merchantId, f.from, f.to, ...linkParams],
  );
  // O gasto é lançado por campanha (e origem); nos outros níveis entra só no total.
  const spendRows =
    level === 'campaign' || level === 'source'
      ? await db().all<{ k: string | null; amount: number }>(
          `SELECT ${level === 'campaign' ? 'utm_campaign' : 'utm_source'} AS k, SUM(amount_cents) AS amount FROM ad_spend
           WHERE merchant_id = ? AND day >= ? AND day <= ? GROUP BY k`,
          [f.merchantId, f.from.slice(0, 10), f.to.slice(0, 10)],
        )
      : [];
  const totalSpend =
    (await db().first<{ amount: number | null }>('SELECT SUM(amount_cents) AS amount FROM ad_spend WHERE merchant_id = ? AND day >= ? AND day <= ?', [
      f.merchantId,
      f.from.slice(0, 10),
      f.to.slice(0, 10),
    ]))?.amount ?? 0;

  // Agrupa pelo valor completo ("nome|id"): duas campanhas com o mesmo nome e ids diferentes ficam separadas.
  const map = new Map<string, ReportRow>();
  const row = (k: string | null) => {
    const key = k ?? '';
    let r = map.get(key);
    if (!r) {
      r = { key: k, label: utmLabel(k), visits: 0, pix: 0, sales: 0, revenueCents: 0, netCents: 0, spendCents: 0 };
      map.set(key, r);
    }
    return r;
  };
  for (const s of sales) {
    const r = row(s.k);
    r.pix += s.n;
    if (s.status === 'paid') {
      r.sales += s.n;
      r.revenueCents += s.amount ?? 0;
      r.netCents += (s.amount ?? 0) - (s.fee ?? 0);
    }
  }
  for (const v of visits) row(v.k).visits += v.n;
  for (const s of spendRows) row(s.k).spendCents += s.amount ?? 0;

  const rows = [...map.values()].sort((a, b) => b.revenueCents - a.revenueCents || b.sales - a.sales || b.visits - a.visits);
  const total = rows.reduce(
    (t, r) => ({
      visits: t.visits + r.visits,
      pix: t.pix + r.pix,
      sales: t.sales + r.sales,
      revenueCents: t.revenueCents + r.revenueCents,
      netCents: t.netCents + r.netCents,
    }),
    { visits: 0, pix: 0, sales: 0, revenueCents: 0, netCents: 0 },
  );
  return { rows, total: { ...total, spendCents: totalSpend, profitCents: total.netCents - totalSpend } };
}

/** Última visita ao checkout que chegou com UTM da Meta (mostra na aba Configurações se as UTMs dos anúncios já funcionam). */
export async function lastMetaUtmVisit(merchantId: string): Promise<string | null> {
  const r = await db().first<{ created_at: string }>(
    `SELECT created_at FROM tracking_visits WHERE merchant_id = ? AND utm_source IN ('FB', 'fb', 'facebook', 'ig', 'instagram') ORDER BY created_at DESC LIMIT 1`,
    [merchantId],
  );
  return r?.created_at ?? null;
}

/** Vendas pagas recentes com a origem, para a lista "Últimas vendas rastreadas". */
export async function recentTrackedSales(merchantId: string, limit = 15) {
  return db().all<{
    id: string;
    customer_name: string;
    amount_cents: number;
    paid_at: string;
    utm_source: string | null;
    utm_campaign: string | null;
    utm_content: string | null;
  }>(
    `SELECT p.id, p.customer_name, p.amount_cents, p.paid_at, t.utm_source, t.utm_campaign, t.utm_content
     FROM payments p LEFT JOIN payment_tracking t ON t.payment_id = p.id
     WHERE p.merchant_id = ? AND p.status = 'paid' ORDER BY p.paid_at DESC LIMIT ?`,
    [merchantId, limit],
  );
}

/* ------------------------------------------------------------------ */
/* API de Conversões da Meta                                           */
/* ------------------------------------------------------------------ */

export const META_GRAPH_VERSION = 'v23.0';

export type CapiConfig = { pixel_id: string; access_token: string; test_event_code: string | null; active: number; updated_at: string };

export async function getCapiConfig(merchantId: string): Promise<CapiConfig | undefined> {
  return db().first<CapiConfig>('SELECT pixel_id, access_token, test_event_code, active, updated_at FROM meta_capi WHERE merchant_id = ?', [merchantId]);
}

export async function saveCapiConfig(
  merchantId: string,
  input: { pixelId: string; accessToken: string; testEventCode: string; active: boolean },
  actorId: string,
) {
  const pixelId = input.pixelId.trim();
  if (!/^\d{10,20}$/.test(pixelId)) throw new AppError('O ID do pixel da Meta tem só números (10 a 20 dígitos).');
  const current = await getCapiConfig(merchantId);
  const token = input.accessToken.trim() || current?.access_token || '';
  if (!/^[A-Za-z0-9_-]{30,600}$/.test(token)) throw new AppError('Cole o token de acesso da API de Conversões (gerado no Gerenciador de Eventos da Meta).');
  const test = input.testEventCode.trim();
  if (test && !/^[A-Za-z0-9]{3,30}$/.test(test)) throw new AppError('Código de teste inválido.');
  await db().run(
    `INSERT INTO meta_capi (merchant_id, pixel_id, access_token, test_event_code, active, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(merchant_id) DO UPDATE SET pixel_id = excluded.pixel_id, access_token = excluded.access_token,
       test_event_code = excluded.test_event_code, active = excluded.active, updated_at = excluded.updated_at`,
    [merchantId, pixelId, token, test || null, input.active ? 1 : 0, nowIso()],
  );
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'tracking.capi_saved', target: pixelId });
}

const hash = (v: string | null | undefined) => (v ? sha256(v.trim().toLowerCase()) : undefined);

/** Monta o evento Purchase no formato da API de Conversões (dados pessoais com SHA-256, como a Meta exige). */
export function buildPurchaseEvent(p: {
  id: string;
  amount_cents: number;
  paid_at: string | null;
  customer_name: string;
  customer_email: string | null;
  customer_document: string | null;
  phone: string | null;
  tracking: { fbc: string | null; fbp: string | null; client_ip: string | null; user_agent: string | null; page_url: string | null } | null;
  productName: string | null;
}) {
  const [first, ...rest] = p.customer_name.trim().split(/\s+/);
  const phone = (p.phone ?? '').replace(/\D/g, '');
  const user_data: Record<string, unknown> = {
    em: p.customer_email ? [hash(p.customer_email)] : undefined,
    ph: phone ? [hash(phone.startsWith('55') ? phone : `55${phone}`)] : undefined,
    fn: first ? [hash(first)] : undefined,
    ln: rest.length ? [hash(rest[rest.length - 1])] : undefined,
    country: [hash('br')],
    external_id: p.customer_document ? [hash(p.customer_document.replace(/\D/g, ''))] : undefined,
    client_ip_address: p.tracking?.client_ip ?? undefined,
    client_user_agent: p.tracking?.user_agent ?? undefined,
    fbc: p.tracking?.fbc ?? undefined,
    fbp: p.tracking?.fbp ?? undefined,
  };
  for (const k of Object.keys(user_data)) if (user_data[k] === undefined) delete user_data[k];
  return {
    event_name: 'Purchase',
    event_time: Math.floor(new Date(p.paid_at ?? Date.now()).getTime() / 1000),
    event_id: p.id, // o mesmo id do pixel do navegador: a Meta descarta a duplicata
    action_source: 'website',
    event_source_url: p.tracking?.page_url ?? undefined,
    user_data,
    custom_data: {
      currency: 'BRL',
      value: Math.round(p.amount_cents) / 100,
      order_id: p.id,
      content_name: p.productName ?? undefined,
      content_type: 'product',
    },
  };
}

/** Envia a venda paga para a API de Conversões da Meta, se o lojista configurou. Nunca quebra o pagamento. */
export async function sendPurchaseToMeta(paymentId: string): Promise<'sent' | 'failed' | 'skipped'> {
  try {
    const p = await db().first<{
      id: string;
      merchant_id: string;
      status: string;
      amount_cents: number;
      paid_at: string | null;
      customer_name: string;
      customer_email: string | null;
      customer_document: string | null;
      metadata: string | null;
      description: string | null;
    }>('SELECT id, merchant_id, status, amount_cents, paid_at, customer_name, customer_email, customer_document, metadata, description FROM payments WHERE id = ?', [
      paymentId,
    ]);
    if (!p || p.status !== 'paid') return 'skipped';
    const cfg = await getCapiConfig(p.merchant_id);
    if (!cfg || !cfg.active) return 'skipped';
    const already = await db().first<{ id: string }>("SELECT id FROM meta_capi_events WHERE payment_id = ? AND status = 'sent' LIMIT 1", [p.id]);
    if (already) return 'skipped';
    const tracking = await db().first<{ fbc: string | null; fbp: string | null; client_ip: string | null; user_agent: string | null; page_url: string | null }>(
      'SELECT fbc, fbp, client_ip, user_agent, page_url FROM payment_tracking WHERE payment_id = ?',
      [p.id],
    );
    const meta = (p.metadata ? JSON.parse(p.metadata) : {}) as Record<string, string>;
    const event = buildPurchaseEvent({ ...p, phone: meta.phone ?? null, tracking: tracking ?? null, productName: p.description });
    const body: Record<string, unknown> = { data: [event] };
    if (cfg.test_event_code) body.test_event_code = cfg.test_event_code;
    let status: 'sent' | 'failed' = 'failed';
    let detail = '';
    try {
      const res = await fetch(`https://graph.facebook.com/${META_GRAPH_VERSION}/${cfg.pixel_id}/events?access_token=${encodeURIComponent(cfg.access_token)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(8000),
      });
      const text = (await res.text()).slice(0, 400);
      status = res.ok ? 'sent' : 'failed';
      detail = res.ok ? text : `HTTP ${res.status}: ${text}`;
    } catch (err) {
      detail = (err instanceof Error ? err.message : 'erro de rede').slice(0, 300);
    }
    await db().run(
      'INSERT INTO meta_capi_events (id, merchant_id, payment_id, event_name, status, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [newId('cev'), p.merchant_id, p.id, 'Purchase', status, detail, nowIso()],
    );
    return status;
  } catch (err) {
    console.error('meta capi', err);
    return 'failed';
  }
}

export async function listCapiEvents(merchantId: string, limit = 20) {
  return db().all<{ id: string; payment_id: string; event_name: string; status: string; detail: string | null; created_at: string }>(
    'SELECT id, payment_id, event_name, status, detail, created_at FROM meta_capi_events WHERE merchant_id = ? ORDER BY created_at DESC LIMIT ?',
    [merchantId, limit],
  );
}
