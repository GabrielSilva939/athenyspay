import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'athenys-meta-')), 'meta.db');
process.env.PIX_KEY = 'athenys@teste.com.br';

let d: any;
let merchantId = '';
let product: any;
const actor = 'usr_adm_meta';
const TOKEN = 'EAAB' + 'x'.repeat(40);
const today = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);

type Call = { method: string; url: URL; body: URLSearchParams | null };
let calls: Call[] = [];
const realFetch = globalThis.fetch;

function fakeMeta() {
  calls = [];
  globalThis.fetch = (async (input: any, init: any = {}) => {
    const url = new URL(String(input));
    if (!url.hostname.endsWith('facebook.com')) return realFetch(input, init);
    const body = init.body ? new URLSearchParams(String(init.body)) : null;
    calls.push({ method: init.method ?? 'GET', url, body });
    const p = url.pathname.replace(/^\/v[\d.]+\//, '');
    const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
    if ((init.method ?? 'GET') === 'POST') return json({ success: true });
    if (p === 'me/adaccounts') return json({ data: [{ id: 'act_111', name: 'Conta Principal', currency: 'BRL', account_status: 1 }, { id: 'act_222', name: 'Conta Antiga', currency: 'BRL', account_status: 2 }] });
    if (p === 'act_111/campaigns')
      return json({ data: [{ id: '1201', name: 'CP01 - Black', status: 'ACTIVE', effective_status: 'ACTIVE', daily_budget: '30000' }, { id: '1202', name: 'CP02 - Remarketing', status: 'PAUSED', effective_status: 'PAUSED', daily_budget: '10000' }] });
    if (p === 'act_111/adsets') return json({ data: [{ id: '5001', name: 'Público quente', campaign_id: '1201', status: 'ACTIVE', effective_status: 'ACTIVE' }] });
    if (p === 'act_111/ads') return json({ data: [{ id: '9001', name: 'Vídeo depoimento', campaign_id: '1201', adset_id: '5001', status: 'ACTIVE', effective_status: 'ACTIVE' }] });
    if (p === 'act_111/insights') {
      const level = url.searchParams.get('level');
      if (level === 'campaign')
        return json({
          data: [
            { campaign_id: '1201', date_start: today, spend: '120.50', impressions: '10000', clicks: '200' },
            { campaign_id: '1202', date_start: today, spend: '30', impressions: '2000', clicks: '20' },
          ],
        });
      if (level === 'adset') return json({ data: [{ adset_id: '5001', date_start: today, spend: '120.50', impressions: '10000', clicks: '200' }] });
      return json({ data: [{ ad_id: '9001', date_start: today, spend: '120.50', impressions: '10000', clicks: '200' }] });
    }
    return new Response(JSON.stringify({ error: { message: 'not found', code: 100 } }), { status: 400 });
  }) as typeof fetch;
}

before(async () => {
  const dbmod = require('../../src/lib/db');
  await dbmod.migrate();
  d = {
    dbmod,
    users: require('../../src/lib/domain/users'),
    payments: require('../../src/lib/domain/payments'),
    products: require('../../src/lib/domain/products'),
    settings: require('../../src/lib/domain/settings'),
    tracking: require('../../src/lib/domain/tracking'),
    meta: require('../../src/lib/domain/meta-ads'),
    report: require('../../src/lib/domain/tracking-report'),
  };
  await d.settings.setSetting('pix_key', 'athenys@teste.com.br');
  const r = await d.users.registerMerchant({ name: 'Loja Meta', email: 'meta@teste.com', password: 'senha12345' });
  merchantId = r.merchantId;
  await dbmod.db().run(`INSERT INTO users (id,email,name,password_hash,role,created_at) VALUES ('${actor}','adm@meta.test','A','x','admin',datetime('now'))`);
  product = await d.products.createProduct(merchantId, { kind: 'digital', name: 'Curso Meta', price: '100' }, actor);
});

async function sale(amount: number, utms: Record<string, string>, status: 'paid' | 'pending' | 'refunded') {
  const m = await d.users.getMerchantById(merchantId);
  const { payment } = await d.payments.createPayment(m, {
    amountCents: amount,
    customerName: 'Cliente',
    customerEmail: `c${Math.random()}@ex.com`,
    paymentLinkId: product.link_id,
    metadata: { product_id: product.id },
    actor: { type: 'public' },
  });
  await d.tracking.savePaymentTracking(payment.id, merchantId, utms);
  if (status !== 'pending') await d.payments.markPaid(payment.id, 'simulation');
  if (status === 'refunded') await d.dbmod.db().run("UPDATE payments SET status = 'refunded', refunded_at = datetime('now') WHERE id = ?", [payment.id]);
  return payment;
}

const range = () => ({
  merchantId,
  fromDay: today,
  toDay: today,
  from: new Date(Date.now() - 86400_000).toISOString(),
  to: new Date(Date.now() + 86400_000).toISOString(),
});

test('plataforma e id pela UTM', () => {
  const r = d.report;
  assert.equal(r.platformOf('FB'), 'meta');
  assert.equal(r.platformOf('instagram'), 'meta');
  assert.equal(r.platformOf('google'), 'google');
  assert.equal(r.platformOf('tiktok'), 'tiktok');
  assert.equal(r.platformOf(null), 'direto');
  assert.equal(r.utmId('CP01 | Black|120210000001'), '120210000001');
  assert.equal(r.utmId('sem-id'), null);
});

test('conectar Meta Ads: valida token, lista contas e sincroniza campanhas, conjuntos, anúncios e gasto', async () => {
  fakeMeta();
  try {
    await assert.rejects(d.meta.connectMeta(merchantId, 'curto', actor), /token/);
    const accounts = await d.meta.connectMeta(merchantId, TOKEN, actor);
    assert.equal(accounts.length, 2);
    assert.deepEqual(accounts.map((a: any) => a.selected), [true, false], 'conta inativa vem desmarcada');
    const r = await d.meta.syncMeta(merchantId, today, today);
    assert.equal(r.ok, true);
    assert.ok(!calls.some((c) => c.url.pathname.includes('act_222')), 'conta desmarcada não é lida');
    const insights = calls.find((c) => c.url.pathname.endsWith('/insights'))!;
    assert.equal(insights.url.searchParams.get('access_token'), TOKEN);
    assert.equal(insights.url.searchParams.get('time_increment'), '1');
    const camp = await d.dbmod.db().first("SELECT * FROM meta_ads_objects WHERE object_id = '1201'");
    assert.equal(camp.daily_budget_cents, 30000);
    const spend = await d.dbmod.db().first("SELECT spend_cents FROM meta_ads_insights WHERE object_id = '1201' AND level = 'campaign'");
    assert.equal(spend.spend_cents, 12050);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('resumo no formato UTMify: líquido, gasto, ROAS, lucro, ROI, margem, imposto, reembolso', async () => {
  await sale(10000, { utm_source: 'FB', utm_campaign: 'CP01 - Black|1201', utm_medium: 'Público quente|5001', utm_content: 'Vídeo depoimento|9001' }, 'paid');
  await sale(10000, { utm_source: 'FB', utm_campaign: 'CP01 - Black|1201', utm_medium: 'Público quente|5001', utm_content: 'Vídeo depoimento|9001' }, 'paid');
  await sale(5000, { utm_source: 'FB', utm_campaign: 'CP02 - Remarketing|1202' }, 'pending');
  await sale(5000, { utm_source: 'google', utm_campaign: 'pesquisa' }, 'refunded');
  await d.report.setTaxPercent(merchantId, '6', actor);
  const s = await d.report.summaryReport(range());
  const net = s.netCents;
  assert.equal(s.grossCents, 20000);
  assert.equal(s.spendCents, 15050);
  assert.equal(s.taxCents, Math.round(net * 0.06));
  assert.equal(s.profitCents, net - 15050 - s.taxCents);
  assert.ok(Math.abs(s.roas - net / 15050) < 1e-9);
  assert.ok(Math.abs(s.roi - s.profitCents / 15050) < 1e-9);
  assert.equal(s.pendingCents, 5000);
  assert.equal(s.refundedCents, 5000);
  assert.ok(Math.abs(s.refundRate - 1 / 3) < 1e-9);
  assert.deepEqual(s.byMethod, [{ method: 'pix', count: 2 }]);
  const google = await d.report.summaryReport({ ...range(), platform: 'google' });
  assert.equal(google.spendCents, 0, 'gasto da Meta não entra no filtro Google');
  assert.equal(google.sales, 0);
});

test('tabela de campanhas: junta gasto da Meta com as vendas pela UTM e desce para conjuntos', async () => {
  const { rows, total } = await d.report.adsReport({ ...range(), level: 'campaign' });
  const cp1 = rows.find((r: any) => r.key === '1201');
  assert.equal(cp1.name, 'CP01 - Black');
  assert.equal(cp1.status, 'ACTIVE');
  assert.equal(cp1.sales, 2);
  assert.equal(cp1.spendCents, 12050);
  assert.equal(cp1.impressions, 10000);
  assert.equal(cp1.dailyBudgetCents, 30000);
  const cp2 = rows.find((r: any) => r.key === '1202');
  assert.equal(cp2.pending, 1);
  assert.ok(!rows.some((r: any) => r.name === 'pesquisa'), 'venda do Google não aparece na aba Meta');
  assert.equal(total.sales, 2);
  const adsets = await d.report.adsReport({ ...range(), level: 'adset', parents: ['1202'] });
  assert.equal(adsets.rows.length, 0, 'conjunto de outra campanha some');
  const adsets2 = await d.report.adsReport({ ...range(), level: 'adset', parents: ['1201'] });
  assert.equal(adsets2.rows[0].key, '5001');
  assert.equal(adsets2.rows[0].sales, 2);
  const paused = await d.report.adsReport({ ...range(), level: 'campaign', status: 'paused' });
  assert.deepEqual(paused.rows.map((r: any) => r.key), ['1202']);
});

test('pausar e mudar orçamento chamam a Meta e só valem para objetos do lojista', async () => {
  fakeMeta();
  try {
    await d.meta.setMetaStatus(merchantId, 'campaign', '1201', false, actor);
    const post = calls.find((c) => c.method === 'POST')!;
    assert.match(post.url.pathname, /\/1201$/);
    assert.equal(post.body!.get('status'), 'PAUSED');
    await d.meta.setMetaBudget(merchantId, 'campaign', '1201', 45000, actor);
    assert.equal(calls.filter((c) => c.method === 'POST')[1].body!.get('daily_budget'), '45000');
    const o = await d.dbmod.db().first("SELECT status, daily_budget_cents FROM meta_ads_objects WHERE object_id = '1201'");
    assert.equal(o.status, 'PAUSED');
    assert.equal(o.daily_budget_cents, 45000);
    await assert.rejects(d.meta.setMetaStatus(merchantId, 'campaign', '999999', true, actor), /Não encontrei/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('token expirado vira mensagem clara e fica salvo como erro da conexão', async () => {
  globalThis.fetch = (async () => new Response(JSON.stringify({ error: { message: 'Error validating access token', code: 190 } }), { status: 400 })) as typeof fetch;
  try {
    const r = await d.meta.syncMeta(merchantId, today, today);
    assert.equal(r.ok, false);
    assert.match(r.error, /expirou/);
    assert.match((await d.meta.getMetaConn(merchantId)).last_error, /expirou/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('conta grande: a sincronização usa poucas consultas ao banco (em produção cada uma é uma chamada HTTP)', async () => {
  const days = Array.from({ length: 30 }, (_, i) => new Date(Date.parse('2026-11-01T12:00:00Z') + i * 86_400_000).toISOString().slice(0, 10));
  const ads = Array.from({ length: 150 }, (_, i) => String(70000 + i));
  globalThis.fetch = (async (input: any) => {
    const url = new URL(String(input));
    const p = url.pathname.replace(/^\/v[\d.]+\//, '');
    const ok = (data: unknown) => new Response(JSON.stringify({ data }), { status: 200 });
    if (p === 'act_111/ads') return ok(ads.map((id) => ({ id, name: `Anúncio "${id}" 'x'`, campaign_id: '1201', adset_id: '5001', status: 'ACTIVE' })));
    if (p === 'act_111/insights' && url.searchParams.get('level') === 'ad') return ok(ads.flatMap((id) => days.map((day) => ({ ad_id: id, date_start: day, spend: '1.23', impressions: '10', clicks: '1' }))));
    return ok([]);
  }) as typeof fetch;
  const database = d.dbmod.db();
  const run = database.run;
  let queries = 0;
  database.run = (...args: any[]) => (queries++, run.apply(database, args));
  try {
    assert.deepEqual(await d.meta.syncMeta(merchantId, days[0], days[29]), { ok: true });
  } finally {
    database.run = run;
    globalThis.fetch = realFetch;
  }
  const saved = await database.first("SELECT COUNT(*) AS n, SUM(spend_cents) AS s FROM meta_ads_insights WHERE level = 'ad' AND day BETWEEN ? AND ?", [days[0], days[29]]);
  assert.deepEqual({ ...saved }, { n: 4500, s: 4500 * 123 });
  assert.ok(queries < 12, `${queries} consultas`);
});
