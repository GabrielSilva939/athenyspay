import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'athenys-apps-')), 'apps.db');
process.env.ALLOW_LOCAL_WEBHOOKS = 'true';
process.env.PIX_KEY = 'athenys@teste.com.br';

const serverOnly = require.resolve('server-only');
require.cache[serverOnly] = { id: serverOnly, filename: serverOnly, loaded: true, exports: {} } as any;

type Received = { url: string; headers: http.IncomingHttpHeaders; body: string };
let received: Received[] = [];
let server: http.Server;
let port = 0;
let reply: { status: number; body: string } = { status: 200, body: 'ok' };
let d: any;
let merchantId = '';
let product: any;
const actor = 'usr_adm_apps';

before(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      received.push({ url: req.url ?? '', headers: req.headers, body });
      res.writeHead(reply.status);
      res.end(reply.body);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  port = (server.address() as any).port;
  const dbmod = require('../../src/lib/db');
  await dbmod.migrate();
  d = {
    dbmod,
    users: require('../../src/lib/domain/users'),
    payments: require('../../src/lib/domain/payments'),
    webhooks: require('../../src/lib/domain/webhooks'),
    apps: require('../../src/lib/domain/apps'),
    catalog: require('../../src/lib/apps-catalog'),
    products: require('../../src/lib/domain/products'),
    settings: require('../../src/lib/domain/settings'),
  };
  await d.settings.setSetting('pix_key', 'athenys@teste.com.br');
  const r = await d.users.registerMerchant({ name: 'Loja Apps', email: 'apps@teste.com', password: 'senha12345' });
  merchantId = r.merchantId;
  await dbmod.db().run(`INSERT INTO users (id,email,name,password_hash,role,created_at) VALUES ('${actor}','adm@apps.test','A','x','admin',datetime('now'))`);
  product = await d.products.createProduct(merchantId, { kind: 'digital', name: 'Curso Apps', price: '100' }, actor);
});

after(() => server?.close());

async function paidSale() {
  const m = await d.users.getMerchantById(merchantId);
  const { payment } = await d.payments.createPayment(m, {
    amountCents: 10000,
    customerName: 'Ana Souza',
    customerEmail: 'ana@ex.com',
    paymentLinkId: product.link_id,
    metadata: { product_id: product.id, phone: '11988887777', subtotal_cents: '10000', utm_source: 'FB', utm_campaign: 'Black|123' },
    actor: { type: 'public' },
  });
  await d.payments.markPaid(payment.id, 'simulation');
  return payment;
}

test('catálogo tem os 10 apps da Cakto com os campos de cada um', () => {
  const ids = d.catalog.APPS.map((a: any) => a.id);
  assert.deepEqual(ids, ['notazz', 'themembers', 'activecampaign', 'spedy', 'astron', 'memberkit', 'utmify', 'smsfunnel', 'voxuy', 'cademi']);
  const cademi = d.catalog.appById('cademi');
  assert.deepEqual(cademi.fields.map((f: any) => f.key), ['token', 'api_key', 'domain']);
});

test('app com URL recebe o webhook no formato Cakto e as credenciais do app; não aparece em Webhooks', async () => {
  await d.apps.createApp(
    merchantId,
    {
      app: 'voxuy',
      name: 'Voxuy recuperação',
      url: `http://127.0.0.1:${port}/voxuy`,
      events: ['purchase_approved', 'boleto_gerado'],
      productIds: [],
      fields: { api_token: 'tok_voxuy_123', plan_id: 'plano-9' },
    },
    actor,
  );
  received = [];
  await paidSale();
  const hits = received.filter((r) => r.url === '/voxuy');
  assert.equal(hits.length, 1);
  const body = JSON.parse(hits[0].body);
  assert.equal(body.event, 'purchase_approved');
  assert.equal(body.data.status, 'paid');
  assert.deepEqual(body.integration, { app: 'voxuy', api_token: 'tok_voxuy_123', plan_id: 'plano-9' });
  const hooks = await d.webhooks.listWebhooks(merchantId);
  assert.equal(hooks.length, 0);
  const apps = await d.apps.listApps(merchantId, 'voxuy');
  assert.equal(apps.length, 1);
  assert.deepEqual(JSON.parse(apps[0].events), ['purchase_approved', 'boleto_gerado']);
});

test('UTMify: pedido no formato da API deles, com UTMs, comissão e token no cabeçalho', () => {
  const app = d.catalog.appById('utmify');
  const items = [
    {
      id: 'pay_1', refId: 'ABC', offer_type: 'main', amount: 80, fees: 3.2, createdAt: '2026-12-21T10:00:00.000Z', paidAt: '2026-12-21T10:05:00.000Z',
      refundedAt: null, customer: { name: 'Ana', email: 'ana@ex.com', phone: '5511988887777', docNumber: '12345678909' },
      product: { id: 'prd_1', name: 'Curso' }, offer: { id: 'lnk_1', name: 'Oferta' }, utm_source: 'FB', utm_campaign: 'Black|123', sck: null,
    },
    { id: 'pay_1_b', offer_type: 'orderbump', amount: 20, fees: 0.8, product: { id: 'ob_1', name: 'Bônus' }, offer: { id: 'ob_1', name: 'Bônus' } },
  ];
  const body = JSON.parse(d.apps.adapterBody(app, { api_token: 't' }, 'purchase_approved', items));
  assert.equal(body.status, 'paid');
  assert.equal(body.paymentMethod, 'pix');
  assert.equal(body.approvedDate, '2026-12-21 10:05:00');
  assert.equal(body.products.length, 2);
  assert.equal(body.products[0].priceInCents, 8000);
  assert.equal(body.trackingParameters.utm_campaign, 'Black|123');
  assert.deepEqual(body.commission, { totalPriceInCents: 10000, gatewayFeeInCents: 400, userCommissionInCents: 9600 });
  assert.equal(d.apps.adapterBody(app, {}, 'pix_expirado', items), null);
  const req = d.apps.adapterRequest(app, { api_token: 'tok' });
  assert.equal(req.url, 'https://api.utmify.com.br/api-credentials/orders');
  assert.equal(req.headers['x-api-token'], 'tok');
});

test('Memberkit e Cademí: libera na compra e tira o acesso no reembolso; credencial nunca fica na URL guardada', async () => {
  const mk = d.catalog.appById('memberkit');
  const on = JSON.parse(d.apps.adapterBody(mk, { classroom_ids: '12,34' }, 'purchase_approved', [{ offer_type: 'main', customer: { name: 'Ana', email: 'a@x.com' } }]));
  assert.deepEqual(on, { full_name: 'Ana', email: 'a@x.com', status: 'active', classroom_ids: [12, 34] });
  const off = JSON.parse(d.apps.adapterBody(mk, {}, 'refund', [{ offer_type: 'main', customer: { name: 'Ana', email: 'a@x.com' } }]));
  assert.equal(off.status, 'inactive');
  assert.equal('blocked' in off, false, 'blocked bane o aluno da escola inteira');

  const cad = d.catalog.appById('cademi');
  const c = JSON.parse(d.apps.adapterBody(cad, { token: 'tk' }, 'refund', [{ offer_type: 'main', refId: 'R1', amount: 50, product: { id: 'p', name: 'C' }, customer: { email: 'a@x.com' } }]));
  assert.equal(c.status, 'cancelado');
  assert.equal(c.token, 'tk');

  await d.apps.createApp(merchantId, { app: 'memberkit', name: 'Alunos', url: '', events: [], productIds: [], fields: { api_key: 'mk_secret_key', classroom_ids: '12, 34' } }, actor);
  const [row] = await d.apps.listApps(merchantId, 'memberkit');
  assert.equal(row.url, 'https://memberkit.com.br/api/v1/users');
  assert.deepEqual(JSON.parse(row.events), ['purchase_approved', 'refund']);
  await assert.rejects(
    d.apps.createApp(merchantId, { app: 'cademi', name: 'X', url: '', events: [], productIds: [], fields: { token: 'a', api_key: 'b', domain: 'não é domínio' } }, actor),
    /Domínio Cademí inválido/,
  );
  await assert.rejects(
    d.apps.createApp(merchantId, { app: 'themembers', name: 'X', url: `http://127.0.0.1:${port}/tm`, events: ['purchase_approved'], productIds: [], fields: {} }, actor),
    /Token da Plataforma/,
  );
});

test('webhook comum aceita todos os eventos da Cakto (os que ainda não existem ficam salvos)', async () => {
  const hook = await d.webhooks.createOrderWebhook(
    merchantId,
    { name: 'Tudo', url: `http://127.0.0.1:${port}/tudo`, events: ['purchase_approved', 'chargeback', 'renewal_pending', 'inventado'], productIds: [], mode: 'individual', secret: '' },
    actor,
  );
  const row = await d.dbmod.db().first('SELECT events FROM webhook_endpoints WHERE id = ?', [hook.id]);
  assert.deepEqual(JSON.parse(row.events), ['purchase_approved', 'chargeback', 'renewal_pending']);
});

test('todo app tem passo a passo', () => {
  for (const a of d.catalog.APPS) assert.ok(a.steps.length >= 3, a.id);
});

test('Spedy recebe a chave do lojista no campo secret, como na Cakto', async () => {
  await d.apps.createApp(
    merchantId,
    { app: 'spedy', name: 'Notas', url: `http://127.0.0.1:${port}/spedy`, events: ['purchase_approved'], productIds: [], fields: { secret: 'chave-da-spedy' } },
    actor,
  );
  // Integração criada antes da correção: tinha um segredo aleatório guardado.
  await d.dbmod.db().run("UPDATE webhook_endpoints SET secret = 'aleatorio' WHERE url LIKE '%/spedy'");
  received = [];
  await paidSale();
  const body = JSON.parse(received.find((r) => r.url === '/spedy')!.body);
  assert.equal(body.secret, 'chave-da-spedy');
  assert.equal(body.integration, undefined);
});

test('ActiveCampaign: contato com tags do evento e do produto, na API da conta', async () => {
  const ac = d.catalog.appById('activecampaign');
  const items = [{ offer_type: 'main', customer: { name: 'Ana Maria Souza', email: 'a@x.com', phone: '5511988887777' }, product: { name: 'Curso, módulo 1' } }];
  const { contact } = JSON.parse(d.apps.adapterBody(ac, { list_id: '3' }, 'purchase_approved', items));
  assert.equal(contact.firstName, 'Ana');
  assert.equal(contact.lastName, 'Maria Souza');
  assert.equal(contact.phone, '+5511988887777');
  assert.equal(contact.tags.length, 2);
  assert.ok(contact.tags[1].endsWith('Curso módulo 1'));
  assert.deepEqual(contact.lists, [{ list: 3 }]);
  assert.equal(JSON.parse(d.apps.adapterBody(ac, { list_id: '3' }, 'refund', items)).contact.lists, undefined);
  const req = d.apps.adapterRequest(ac, { api_url: 'https://loja.api-us1.com/', api_key: 'k' });
  assert.equal(req.url, 'https://loja.api-us1.com/api/3/contact/sync');
  assert.equal(req.headers['api-token'], 'k');
  // Integração antiga: a URL colada fica no endpoint.
  assert.equal(d.apps.adapterRequest(ac, { api_key: 'k' }, 'https://loja.api-us1.com/x').url, 'https://loja.api-us1.com/api/3/contact/sync');
});

test('teste recusado mostra o motivo do app e não entra na fila de reenvio', async () => {
  const [app] = await d.apps.listApps(merchantId, 'spedy');
  reply = { status: 401, body: '{"message":"Chave inválida"}' };
  try {
    assert.equal(await d.webhooks.sendTestEvent(merchantId, app.endpoint_id, 'purchase_approved'), false);
  } finally {
    reply = { status: 200, body: 'ok' };
  }
  const [last] = await d.apps.recentAppDeliveries(merchantId, 'spedy');
  assert.equal(last.status, 'failed');
  assert.match(last.last_error, /HTTP 401: .*Chave inválida/);
});

test('API: a cobrança vai com o QR Code e só a loja dona consegue consultar', async () => {
  const m = await d.users.getMerchantById(merchantId);
  const { payment } = await d.payments.createPayment(m, { amountCents: 197990, customerName: 'Marina Duarte', actor: { type: 'api' } });
  const own = await d.payments.getPaymentForMerchantChecked(merchantId, payment.id);
  const body = await d.payments.serializePaymentWithQr(own);
  assert.match(body.pix.qr_code_svg, /^<svg/);
  assert.equal(body.amount_cents, 197990);
  assert.equal(await d.payments.getPaymentForMerchantChecked('mer_outra', payment.id), null);
  assert.equal((await d.payments.serializePaymentWithQr({ ...own, status: 'paid' })).pix.qr_code_svg, null);
});
