import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'athenys-whc-')), 'whc.db');
process.env.ALLOW_LOCAL_WEBHOOKS = 'true';
process.env.PIX_KEY = 'athenys@teste.com.br';

// 'server-only' impede importar lib/auth fora do Next; no teste ele vira um módulo vazio.
const serverOnly = require.resolve('server-only');
require.cache[serverOnly] = { id: serverOnly, filename: serverOnly, loaded: true, exports: {} } as any;

type Received = { headers: http.IncomingHttpHeaders; body: string };
let received: Received[] = [];
let server: http.Server;
let port = 0;
let d: any;
let merchantId = '';
let product: any;
let bumpId = '';
const actor = 'usr_adm_whc';

before(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      received.push({ headers: req.headers, body });
      res.writeHead(200);
      res.end('ok');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  port = (server.address() as any).port;
  const dbmod = require('../../src/lib/db');
  await dbmod.migrate();
  d = {
    dbmod,
    users: require('../../src/lib/domain/users'),
    merchants: require('../../src/lib/domain/merchants'),
    payments: require('../../src/lib/domain/payments'),
    webhooks: require('../../src/lib/domain/webhooks'),
    products: require('../../src/lib/domain/products'),
    growth: require('../../src/lib/domain/growth'),
    settings: require('../../src/lib/domain/settings'),
    auth: require('../../src/lib/auth'),
    api: require('../../src/lib/api'),
  };
  await d.settings.setSetting('pix_key', 'athenys@teste.com.br');
  const r = await d.users.registerMerchant({ name: 'Loja Cakto', email: 'whc@teste.com', password: 'senha12345' });
  merchantId = r.merchantId;
  await dbmod.db().run(`INSERT INTO users (id,email,name,password_hash,role,created_at) VALUES ('${actor}','adm@whc.test','A','x','admin',datetime('now'))`);
  product = await d.products.createProduct(merchantId, { kind: 'digital', name: 'Curso Athenys', price: '100' }, actor);
  bumpId = await d.growth.createOrderBump(merchantId, product.link_id, 'Bônus', '', '20', actor);
  if (typeof bumpId !== 'string') bumpId = (await dbmod.db().first('SELECT id FROM order_bumps WHERE link_id = ?', [product.link_id])).id;
});

after(() => server?.close());

async function sale(amount: number, withBump: boolean) {
  const m = await d.users.getMerchantById(merchantId);
  const metadata: Record<string, string> = { product_id: product.id, phone: '11988887777', subtotal_cents: String(amount) };
  if (withBump) metadata.order_bump = bumpId;
  const { payment } = await d.payments.createPayment(m, {
    amountCents: amount,
    customerName: 'Ana Souza',
    customerEmail: 'ana@ex.com',
    paymentLinkId: product.link_id,
    metadata,
    actor: { type: 'public' },
  });
  return payment;
}

test('webhook formato Cakto: individual manda um evento por item com secret, assinatura e campos da Cakto', async () => {
  const hook = await d.webhooks.createOrderWebhook(
    merchantId,
    { name: 'Teste', url: `http://127.0.0.1:${port}/hook`, events: ['purchase_approved'], productIds: [], mode: 'individual', secret: '' },
    actor,
  );
  received = [];
  const p = await sale(12000, true);
  assert.equal(received.length, 0, 'pix_gerado não foi assinado');
  await d.payments.markPaid(p.id, 'simulation');
  assert.equal(received.length, 2);
  const bodies = received.map((r) => JSON.parse(r.body));
  assert.deepEqual(bodies.map((b) => b.event), ['purchase_approved', 'purchase_approved']);
  assert.equal(bodies[0].secret, hook.secret);
  const main = bodies.find((b) => b.data.offer_type === 'main').data;
  const bump = bodies.find((b) => b.data.offer_type === 'orderbump').data;
  assert.equal(main.status, 'paid');
  assert.equal(main.amount, 100);
  assert.equal(bump.amount, 20);
  assert.equal(bump.parent_order, main.refId);
  assert.equal(main.product.name, 'Curso Athenys');
  assert.equal(main.customer.phone, '5511988887777');
  assert.equal(main.paymentMethod, 'pix');
  const r0 = received[0];
  const ts = String(r0.headers['x-athenys-timestamp']);
  const expected = crypto.createHmac('sha256', hook.secret).update(`${ts}.${r0.body}`).digest('hex');
  assert.equal(r0.headers['x-athenys-signature'], `v1=${expected}`);
  assert.equal(r0.headers['user-agent'], 'AthenysBot/1.0');
  await d.webhooks.deactivateEndpoint(merchantId, hook.id, actor);
});

test('webhook formato Cakto: agrupado manda a venda inteira numa lista e respeita o filtro de produtos', async () => {
  const other = await d.products.createProduct(merchantId, { kind: 'digital', name: 'Outro', price: '50' }, actor);
  const onlyOther = await d.webhooks.createOrderWebhook(
    merchantId,
    { name: 'Só outro', url: `http://127.0.0.1:${port}/a`, events: ['pix_gerado'], productIds: [other.id], mode: 'grouped', secret: '' },
    actor,
  );
  const grouped = await d.webhooks.createOrderWebhook(
    merchantId,
    { name: 'Agrupado', url: `http://127.0.0.1:${port}/b`, events: ['pix_gerado'], productIds: [product.id], mode: 'grouped', secret: 'minha-chave-secreta-123' },
    actor,
  );
  assert.equal(grouped.secret, 'minha-chave-secreta-123');
  received = [];
  await sale(12000, true);
  assert.equal(received.length, 1);
  const body = JSON.parse(received[0].body);
  assert.equal(body.event, 'pix_gerado');
  assert.ok(Array.isArray(body.data));
  assert.equal(body.data.length, 2);
  assert.equal(body.data[0].status, 'waiting_payment');
  assert.ok(body.data[0].pix.qrCode);
  await d.webhooks.deactivateEndpoint(merchantId, onlyOther.id, actor);
  await d.webhooks.deactivateEndpoint(merchantId, grouped.id, actor);
});

test('webhook formato Cakto: validações e evento de teste', async () => {
  const base = { name: 'X', url: `http://127.0.0.1:${port}/c`, events: ['purchase_approved'], productIds: [], mode: 'individual', secret: '' };
  await assert.rejects(d.webhooks.createOrderWebhook(merchantId, { ...base, name: '' }, actor), /nome/);
  await assert.rejects(d.webhooks.createOrderWebhook(merchantId, { ...base, events: ['evento_inventado'] }, actor), /evento/);
  await assert.rejects(d.webhooks.createOrderWebhook(merchantId, { ...base, productIds: ['prd_de_outra_loja'] }, actor), /Produto/);
  await assert.rejects(d.webhooks.createOrderWebhook(merchantId, { ...base, secret: 'curta' }, actor), /16 a 100/);
  const hook = await d.webhooks.createOrderWebhook(merchantId, base, actor);
  received = [];
  assert.equal(await d.webhooks.sendTestEvent(merchantId, hook.id, 'refund'), true);
  const body = JSON.parse(received[0].body);
  assert.equal(body.event, 'refund');
  assert.equal(body.data.status, 'refunded');
  const stats = await d.webhooks.deliveryStats24h(merchantId);
  assert.ok(stats.delivered >= 4);
});

test('API: escopos da chave liberam só o que foi marcado', async () => {
  const key = await d.auth.createApiKey(merchantId, 'Só produtos', actor, ['products:read']);
  const req = () => new Request('http://x/api/v1', { headers: { authorization: `Bearer ${key}` } });
  const okRes = await d.api.withApiAuth(req(), async () => d.api.ok({ ok: true }), 'products:read');
  assert.equal(okRes.status, 200);
  const denied = await d.api.withApiAuth(req(), async () => d.api.ok({ ok: true }), 'payments:write');
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).error.code, 'insufficient_scope');
  const writeKey = await d.auth.createApiKey(merchantId, 'Links', actor, ['links:write']);
  const r2 = await d.api.withApiAuth(new Request('http://x', { headers: { authorization: `Bearer ${writeKey}` } }), async () => d.api.ok({}), 'links:read');
  assert.equal(r2.status, 200, 'escrita inclui leitura');
  await assert.rejects(d.auth.createApiKey(merchantId, 'Nada', actor, []), /escopo/);
  const legacy = await d.auth.createApiKey(merchantId, 'Antiga', actor);
  const r3 = await d.api.withApiAuth(new Request('http://x', { headers: { authorization: `Bearer ${legacy}` } }), async () => d.api.ok({}), 'withdrawals:write');
  assert.equal(r3.status, 200, 'chave sem escopos mantém acesso total');
});
