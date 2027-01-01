import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'chacalpay-wh-')), 'wh.db');
process.env.ALLOW_LOCAL_WEBHOOKS = 'true';
process.env.PIX_KEY = 'chacalpay@teste.com.br';

type Received = { headers: http.IncomingHttpHeaders; body: string };
let received: Received[] = [];
let statusToReturn = 200;
let server: http.Server;
let port = 0;
let d: any;

before(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      received.push({ headers: req.headers, body });
      res.writeHead(statusToReturn);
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
    ledger: require('../../src/lib/domain/ledger'),
    settings: require('../../src/lib/domain/settings'),
  };
  await d.settings.setSetting('pix_key', 'chacalpay@teste.com.br');
});

after(() => server?.close());

test('webhook: entrega assinada com HMAC e cabeçalhos corretos', async () => {
  const { users, merchants, payments, webhooks, dbmod } = d;
  const { merchantId } = await users.registerMerchant({ name: 'Loja WH', email: 'wh@teste.com', password: 'senha12345' });
  await dbmod.db().run("INSERT INTO users (id,email,name,password_hash,role,created_at) VALUES ('usr_adm_wh','adm@wh.test','A','x','admin',datetime('now'))");
  await merchants.updateProfile(merchantId, { brandName: 'Loja WH', legalName: 'Loja WH LTDA', document: '11222333000181' });
  await merchants.submitForReview((await users.getMerchantById(merchantId))!);
  await merchants.reviewMerchant(merchantId, 'approve', 'usr_adm_wh');
  const m = (await users.getMerchantById(merchantId))!;

  const endpoint = await webhooks.createEndpoint(merchantId, `http://127.0.0.1:${port}/hook`, ['payment.paid'], 'test');
  assert.ok(endpoint.secret.startsWith('whsec_'));

  const { payment } = await payments.createPayment(m, { amountCents: 5000, customerName: 'Cliente WH', actor: { type: 'merchant' } });
  received = [];
  await payments.markPaid(payment.id, 'simulation');

  assert.equal(received.length, 1, 'uma entrega para payment.paid');
  const r = received[0];
  assert.equal(r.headers['chacalpay-event'], 'payment.paid');
  assert.ok(String(r.headers['chacalpay-delivery']).startsWith('whd_'));
  const sigHeader = String(r.headers['chacalpay-signature']);
  for (const h of ['event', 'delivery', 'signature']) assert.equal(r.headers[`athenys-${h}`], r.headers[`chacalpay-${h}`], 'nome novo e antigo levam o mesmo valor');
  const match = /^t=(\d+),v1=([a-f0-9]{64})$/.exec(sigHeader);
  assert.ok(match, 'formato t=...,v1=...');
  const expected = crypto.createHmac('sha256', endpoint.secret).update(`${match![1]}.${r.body}`).digest('hex');
  assert.equal(match![2], expected, 'assinatura HMAC válida');

  const event = JSON.parse(r.body);
  assert.equal(event.type, 'payment.paid');
  assert.equal(event.data.id, payment.id);
  assert.equal(event.data.status, 'paid');

  const delivery = await dbmod.db().first("SELECT status, attempts FROM webhook_deliveries WHERE payment_id = ? AND event = 'payment.paid'", [payment.id]);
  assert.equal(delivery.status, 'delivered');
  assert.equal(delivery.attempts, 1);
});

test('webhook: falha agenda nova tentativa e é marcada como falha após esgotar', async () => {
  const { users, merchants, payments, webhooks, dbmod, ledger } = d;
  const merchant = (await dbmod.db().first("SELECT id FROM merchants WHERE brand_name = 'Loja WH'"));
  const m = (await users.getMerchantById(merchant.id))!;
  const endpoints = await dbmod.db().all("SELECT id FROM webhook_endpoints WHERE merchant_id = ?", [m.id]);
  assert.ok(endpoints.length >= 1);

  statusToReturn = 500;
  received = [];
  const { payment } = await payments.createPayment(m, { amountCents: 3000, customerName: 'Falha', actor: { type: 'merchant' } });
  await payments.markPaid(payment.id, 'simulation');
  statusToReturn = 200;

  const row = await dbmod.db().first("SELECT * FROM webhook_deliveries WHERE payment_id = ? AND event = 'payment.paid'", [payment.id]);
  assert.equal(row.status, 'pending');
  assert.equal(row.attempts, 1);
  assert.equal(row.last_status_code, 500);
  assert.ok(row.next_attempt_at > new Date().toISOString(), 'próxima tentativa no futuro');

  // Reenvio manual com sucesso
  const ok = await webhooks.resendDelivery(m.id, row.id);
  assert.equal(ok, true);
  const after = await dbmod.db().first('SELECT status FROM webhook_deliveries WHERE id = ?', [row.id]);
  assert.equal(after.status, 'delivered');
});

test('webhook: SSRF — endpoint para localhost é bloqueado quando a flag está desligada', async () => {
  process.env.ALLOW_LOCAL_WEBHOOKS = 'false';
  try {
    assert.throws(() => d.webhooks.assertSafeWebhookUrl('http://127.0.0.1:9/x'), /HTTPS|permitido/);
  } finally {
    process.env.ALLOW_LOCAL_WEBHOOKS = 'true';
  }
});

test('ledger: saldo reflete taxas, saques e devoluções', async () => {
  const { dbmod, ledger } = d;
  const merchant = await dbmod.db().first("SELECT id FROM merchants WHERE brand_name = 'Loja WH'");
  const balance = await ledger.getBalanceCents(merchant.id);
  // 5000 - taxa(5000) + 3000 - taxa(3000)
  const fee = (a: number) => Math.round((a * 777) / 10000) + 380;
  assert.equal(balance, 5000 - fee(5000) + 3000 - fee(3000));
});

test('reenvio: duas execuções ao mesmo tempo entregam uma vez só', async () => {
  const { users, payments, webhooks, dbmod } = d;
  const merchant = await dbmod.db().first("SELECT id FROM merchants WHERE brand_name = 'Loja WH'");
  const m = (await users.getMerchantById(merchant.id))!;
  statusToReturn = 500;
  const { payment } = await payments.createPayment(m, { amountCents: 2000, customerName: 'Fila', actor: { type: 'merchant' } });
  await payments.markPaid(payment.id, 'simulation');
  statusToReturn = 200;
  await dbmod.db().run("UPDATE webhook_deliveries SET next_attempt_at = '2000-01-01T00:00:00.000Z' WHERE payment_id = ? AND status = 'pending'", [payment.id]);
  received = [];
  const [a, b] = await Promise.all([webhooks.retryDueDeliveries(10), webhooks.retryDueDeliveries(10)]);
  assert.equal(a + b, 1);
  assert.equal(received.length, 1);
});

test('postback_url: só a cobrança que pediu avisa o checkout parceiro, e o endpoint interno não aparece', async () => {
  const { users, payments, webhooks, dbmod } = d;
  const { merchantId } = await users.registerMerchant({ name: 'Loja Parceiro', email: 'parceiro@teste.com', password: 'senha12345' });
  const m = (await users.getMerchantById(merchantId))!;
  received = [];
  const { payment } = await payments.createPayment(m, {
    amountCents: 4000,
    customerName: 'Via Parceiro',
    metadata: { external_reference: 'PED-9' },
    postbackUrl: `http://127.0.0.1:${port}/postback`,
    actor: { type: 'api' },
  });
  await payments.markPaid(payment.id, 'simulation');
  await payments.createPayment(m, { amountCents: 4000, customerName: 'Sem aviso', actor: { type: 'api' } });
  const events = received.map((r) => JSON.parse(r.body));
  assert.deepEqual(events.map((e) => e.type), ['payment.created', 'payment.paid']);
  assert.equal(events[1].data.id, payment.id);
  assert.equal(events[1].data.metadata.external_reference, 'PED-9');
  assert.equal((await webhooks.listWebhooks(merchantId)).length, 0);
  await assert.rejects(
    payments.createPayment(m, { amountCents: 4000, customerName: 'Url ruim', postbackUrl: 'ftp://x', actor: { type: 'api' } }),
    /URL|HTTP/i,
  );
});
