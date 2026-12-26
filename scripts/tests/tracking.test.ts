import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'athenys-trk-')), 'trk.db');
process.env.PIX_KEY = 'athenys@teste.com.br';

let d: any;
let merchantId = '';
let product: any;
const actor = 'usr_adm_trk';
const sha = (v: string) => crypto.createHash('sha256').update(v).digest('hex');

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
  };
  await d.settings.setSetting('pix_key', 'athenys@teste.com.br');
  const r = await d.users.registerMerchant({ name: 'Loja Trk', email: 'trk@teste.com', password: 'senha12345' });
  merchantId = r.merchantId;
  await dbmod.db().run(`INSERT INTO users (id,email,name,password_hash,role,created_at) VALUES ('${actor}','adm@trk.test','A','x','admin',datetime('now'))`);
  product = await d.products.createProduct(merchantId, { kind: 'digital', name: 'Curso Trk', price: '100' }, actor);
});

async function sale(amount: number, utms: Record<string, string>, paid: boolean) {
  const m = await d.users.getMerchantById(merchantId);
  const { payment } = await d.payments.createPayment(m, {
    amountCents: amount,
    customerName: 'Ana Maria Souza',
    customerEmail: 'Ana@Ex.com',
    customerDocument: '52998224725',
    paymentLinkId: product.link_id,
    metadata: { product_id: product.id, phone: '11988887777' },
    actor: { type: 'public' },
  });
  await d.tracking.savePaymentTracking(payment.id, merchantId, { ...utms, fbp: 'fb.1.1.123', clientIp: '200.1.2.3', userAgent: 'UA' });
  if (paid) await d.payments.markPaid(payment.id, 'simulation');
  return payment;
}

test('visita: valida o visitante e não conta de novo em 30 minutos', async () => {
  const t = d.tracking;
  await assert.rejects(t.recordVisit(product.link_id, 'curto', {}, 'mobile'), /Visitante inválido/);
  assert.equal(await t.recordVisit(product.link_id, 'visitante_abc123', { utm_campaign: 'bf|111' }, 'mobile'), true);
  assert.equal(await t.recordVisit(product.link_id, 'visitante_abc123', { utm_campaign: 'bf|111' }, 'mobile'), false);
  assert.equal(await t.recordVisit(product.link_id, 'visitante_xyz789', { utm_campaign: 'bf|111' }, 'desktop'), true);
});

test('códigos dos anúncios: cada plataforma chega com a origem e o ID certos', async () => {
  const { utmCode, AD_PLATFORMS } = require('../../src/lib/utm-codes');
  const rep = require('../../src/lib/domain/tracking-report');
  // Simula o clique: a plataforma troca as macros de ID por números e as de nome por texto.
  const click = (code: string) =>
    Object.fromEntries(
      new URLSearchParams(
        code.replace(/\{\{[a-z.]*id\}\}|__(CAMPAIGN_ID|AID|CID|CMPNID|ADSETID|ADID)__|\{(campaignid|adgroupid|creative)\}/g, '123456').replace(/\{\{[^}]*\}\}|__[A-Z_]+?__|\{keyword\}/g, 'Nome'),
      ),
    );
  for (const p of AD_PLATFORMS) {
    const u = click(utmCode(p.id)) as Record<string, string>;
    assert.equal(rep.platformOf(u.utm_source), p.id);
    assert.equal(u.utm_campaign, p.id === 'google' ? '123456' : 'Nome|123456');
    assert.equal(u.utm_content, p.id === 'google' ? '123456' : 'Nome|123456');
  }
  assert.equal((click(utmCode('google', ' Black | Friday & Pix ')) as Record<string, string>).utm_campaign, 'Black Friday & Pix|123456');

  const r = await d.users.registerMerchant({ name: 'Loja Codigos', email: 'cod@teste.com', password: 'senha12345' });
  const prod = await d.products.createProduct(r.merchantId, { kind: 'digital', name: 'Curso Cod', price: '100' }, actor);
  // Link de bio e macro não trocada não contam como anúncio funcionando.
  await d.tracking.recordVisit(prod.link_id, 'visitante_bio00001', { utm_source: 'instagram', utm_campaign: 'bio' }, 'mobile');
  await d.tracking.recordVisit(prod.link_id, 'visitante_bio00002', { utm_source: 'tiktok', utm_campaign: '__CAMPAIGN_NAME__|__CAMPAIGN_ID__' }, 'mobile');
  assert.deepEqual(await rep.lastAdVisits(r.merchantId), {});
  await d.tracking.recordVisit(prod.link_id, 'visitante_ads00001', click(utmCode('kwai')), 'mobile');
  await d.tracking.recordVisit(prod.link_id, 'visitante_ads00002', click(utmCode('google')), 'mobile');
  assert.deepEqual(Object.keys(await rep.lastAdVisits(r.merchantId)).sort(), ['google', 'kwai']);
});

test('relatório: agrupa por campanha com visitas, Pix, vendas, gasto, lucro', async () => {
  const t = d.tracking;
  await sale(10000, { utm_source: 'FB', utm_campaign: 'bf|111', utm_medium: 'quente|222' }, true);
  await sale(10000, { utm_source: 'FB', utm_campaign: 'bf|111', utm_medium: 'quente|222' }, false);
  await sale(5000, {}, true);
  const today = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
  await t.addAdSpend(merchantId, { day: today, source: 'FB', campaign: 'bf|111', amount: '40,00' }, actor);
  const from = new Date(Date.now() - 86400_000).toISOString();
  const to = new Date(Date.now() + 86400_000).toISOString();
  const { rows, total } = await t.trackingReport({ merchantId, from, to }, 'campaign');
  const bf = rows.find((r: any) => r.key === 'bf|111');
  assert.equal(bf.label, 'bf');
  assert.equal(bf.visits, 2);
  assert.equal(bf.pix, 2);
  assert.equal(bf.sales, 1);
  assert.equal(bf.revenueCents, 10000);
  assert.equal(bf.spendCents, 4000);
  const direct = rows.find((r: any) => r.key === null);
  assert.equal(direct.label, 'Sem UTM (direto)');
  assert.equal(direct.sales, 1);
  assert.equal(total.sales, 2);
  assert.equal(total.revenueCents, 15000);
  assert.equal(total.spendCents, 4000);
  assert.equal(total.profitCents, total.netCents - 4000);
  const adset = await t.trackingReport({ merchantId, from, to }, 'adset');
  assert.ok(adset.rows.find((r: any) => r.key === 'quente|222' && r.sales === 1));
  const other = await d.products.createProduct(merchantId, { kind: 'digital', name: 'Outro', price: '10' }, actor);
  const filtered = await t.trackingReport({ merchantId, from, to, productId: other.id }, 'campaign');
  assert.equal(filtered.total.sales, 0);
});

test('API de Conversões: evento Purchase com dados em SHA-256 e mesmo id do pixel', () => {
  const ev = d.tracking.buildPurchaseEvent({
    id: 'pay_1', amount_cents: 19790, paid_at: '2026-12-20T10:00:00.000Z', customer_name: 'Ana Maria Souza', customer_email: ' Ana@Ex.com ',
    customer_document: '529.982.247-25', phone: '(11) 98888-7777', tracking: { fbc: 'fb.1.1.abc', fbp: 'fb.1.1.123', client_ip: '200.1.2.3', user_agent: 'UA', page_url: null },
    productName: 'Curso',
  });
  assert.equal(ev.event_id, 'pay_1');
  assert.equal(ev.event_name, 'Purchase');
  assert.deepEqual(ev.user_data.em, [sha('ana@ex.com')]);
  assert.deepEqual(ev.user_data.ph, [sha('5511988887777')]);
  assert.deepEqual(ev.user_data.fn, [sha('ana')]);
  assert.deepEqual(ev.user_data.ln, [sha('souza')]);
  assert.deepEqual(ev.user_data.external_id, [sha('52998224725')]);
  assert.equal(ev.user_data.fbc, 'fb.1.1.abc');
  assert.equal(ev.custom_data.value, 197.9);
  assert.equal(ev.custom_data.currency, 'BRL');
});

test('API de Conversões: envia uma vez por venda paga e registra o resultado', async () => {
  const t = d.tracking;
  await assert.rejects(t.saveCapiConfig(merchantId, { pixelId: 'abc', accessToken: 'x'.repeat(40), testEventCode: '', active: true }, actor));
  await t.saveCapiConfig(merchantId, { pixelId: '123456789012345', accessToken: 'EAAB' + 'x'.repeat(40), testEventCode: 'TEST123', active: true }, actor);
  const calls: { url: string; body: any }[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: any, init: any) => {
    if (String(url).includes('graph.facebook.com')) {
      calls.push({ url: String(url), body: JSON.parse(init.body) });
      return new Response('{"events_received":1}', { status: 200 });
    }
    return realFetch(url, init);
  }) as typeof fetch;
  try {
    const p = await sale(10000, { utm_campaign: 'bf|111' }, true);
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /\/v\d+\.\d+\/123456789012345\/events\?access_token=EAAB/);
    assert.equal(calls[0].body.test_event_code, 'TEST123');
    assert.equal(calls[0].body.data[0].event_id, p.id);
    assert.equal(calls[0].body.data[0].user_data.client_ip_address, '200.1.2.3');
    assert.equal(await t.sendPurchaseToMeta(p.id), 'skipped', 'não manda duas vezes');
    const evs = await t.listCapiEvents(merchantId);
    assert.equal(evs[0].status, 'sent');
    // Salvar sem token mantém o atual.
    await t.saveCapiConfig(merchantId, { pixelId: '123456789012345', accessToken: '', testEventCode: '', active: false }, actor);
    assert.equal((await t.getCapiConfig(merchantId)).access_token, 'EAAB' + 'x'.repeat(40));
    await sale(10000, {}, true);
    assert.equal(calls.length, 1, 'desativado não envia');
  } finally {
    globalThis.fetch = realFetch;
  }
});
