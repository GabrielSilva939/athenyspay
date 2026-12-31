import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'athenys-asaas-')), 'asaas.db');
process.env.PIX_KEY = 'chacalpay@teste.com.br';
process.env.ASAAS_API_KEY = '$aact_prod_chave-de-teste';
process.env.APP_URL = 'https://loja.teste';
process.env.PIX_ALLOW_WITHOUT_SPLIT = 'true';
delete process.env.PIX_PROVIDER;

/** Servidor falso com o formato da documentação do Asaas (API v3). */
const RANDOM_KEY = 'b6295ee1-f054-47d1-9e90-ee57b74f60d9';
let pixKeys: any[] = [];
let hooks: any[] = [];
const paid: any[] = [];
const calls: { method: string; url: string; body: any; agent?: string }[] = [];
let breakNext: { status: number; json?: unknown; headers?: Record<string, string> } | null = null;
let server: http.Server;
let base = '';
let d: any;
let merchant: any;
let asaas: any;

before(async () => {
  server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : null;
      const url = new URL(req.url!, 'http://x');
      calls.push({ method: req.method!, url: req.url!, body, agent: req.headers['user-agent'] });
      const send = (status: number, json: unknown, headers = {}) => res.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(json));
      if (req.headers.access_token !== '$aact_prod_chave-de-teste') return send(401, { errors: [{ code: 'invalid_access_token', description: 'A chave de API é inválida' }] });
      if (breakNext) {
        const b = breakNext;
        breakNext = null;
        return send(b.status, b.json ?? null, b.headers);
      }
      if (url.pathname === '/pix/addressKeys') return send(200, { data: pixKeys });
      if (url.pathname === '/pix/qrCodes/static') {
        const id = crypto.randomUUID().replace(/-/g, '');
        return send(200, { id, payload: `00020126${id}`, allowsMultiplePayments: false, externalReference: body.externalReference });
      }
      if (url.pathname === '/payments') return send(200, { data: paid.filter((p) => p.pixQrCodeId === url.searchParams.get('pixQrCodeId')) });
      if (url.pathname.startsWith('/webhooks')) {
        if (req.method === 'GET') return send(200, { data: hooks });
        if (req.method === 'POST') hooks.push({ id: `wh${hooks.length}`, ...body });
        else Object.assign(hooks.find((h) => h.id === url.pathname.split('/').pop()), body);
        return send(200, {});
      }
      return send(404, null);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as any).port}`;
  d = {
    db: require('../../src/lib/db'),
    users: require('../../src/lib/domain/users'),
    payments: require('../../src/lib/domain/payments'),
    ledger: require('../../src/lib/domain/ledger'),
    partners: require('../../src/lib/providers'),
    routes: require('../../src/lib/domain/pix-route'),
    mod: require('../../src/lib/providers/asaas'),
    route: require('../../src/app/api/webhooks/asaas/route'),
  };
  await d.db.migrate();
  await d.db.db().run("INSERT INTO settings (key, value) VALUES ('pix_new_accounts', 'all')");
  const r = await d.users.registerMerchant({ name: 'Loja Asaas', email: 'asaas@t.test', password: 'senha12345', personType: 'pj', document: '11222333000181', legalName: 'Loja Asaas Ltda', responsibleName: 'Ana Souza', phone: '31999990000' });
  await d.db.db().run("UPDATE merchants SET status = 'approved' WHERE id = ?", [r.merchantId]);
  merchant = await d.db.db().first('SELECT * FROM merchants WHERE id = ?', [r.merchantId]);
  asaas = make();
  d.partners.setPixProviderForTests(asaas);
});
after(() => server.close());

const make = () => new d.mod.AsaasProvider(d.mod.asaasConfigFromEnv(), base);
const pay = async (over = {}) => (await d.payments.createPayment(merchant, { amountCents: 4990, customerName: 'Rita Lima', actor: { type: 'public' }, ...over })).payment;
const refOf = async (id: string) => (await d.db.db().first('SELECT provider_charge_id FROM payment_provider_refs WHERE payment_id = ?', [id])).provider_charge_id;
const statusOf = async (id: string) => (await d.db.db().first('SELECT status FROM payments WHERE id = ?', [id])).status;
const received = (qr: string, over = {}) => paid.push({ id: `pay_${paid.length}`, pixQrCodeId: qr, billingType: 'PIX', status: 'RECEIVED', value: 49.9, netValue: 48.91, ...over });
const notify = (event: string, qr: string | null, token = d.mod.asaasWebhookToken(process.env.ASAAS_API_KEY!)) =>
  d.route.POST(new Request('https://loja.teste/api/webhooks/asaas', { method: 'POST', headers: { 'asaas-access-token': token }, body: JSON.stringify({ id: 'evt_1', event, payment: { id: 'pay_x', pixQrCodeId: qr } }) })).then((r: Response) => r.status);
const quiet = async (fn: () => Promise<unknown>) => {
  const lines: string[] = [];
  const original = console.error;
  console.error = (...a: unknown[]) => void lines.push(a.join(' '));
  try { await fn(); } finally { console.error = original; }
  return lines;
};

test('sem chave Pix aleatória não gera Pix, e nunca usa a que mostra o CPF', async () => {
  pixKeys = [{ key: '52998224725', type: 'CPF', status: 'ACTIVE' }];
  const lines = await quiet(() => assert.rejects(pay(), /Não foi possível gerar o Pix/));
  assert.match(lines[0], /sem chave Pix aleatória/);
  await assert.rejects(asaas.prepare('dono@t.test'), /Falta uma chave Pix aleatória/);
  assert.ok(!calls.some((c) => c.url.includes('qrCodes')));
  pixKeys.push({ key: RANDOM_KEY, type: 'EVP', status: 'ACTIVE' });
});

test('cobrança sai só com o nome do comprador, de uso único e com prazo', async () => {
  const p = await pay();
  const { body, agent } = calls.at(-1)!;
  assert.deepEqual(body, { addressKey: RANDOM_KEY, value: 49.9, format: 'PAYLOAD', expirationSeconds: body.expirationSeconds, allowsMultiplePayments: false, externalReference: p.pix_txid });
  assert.ok(body.expirationSeconds > 0);
  assert.equal(agent, 'AthenysPay');
  assert.match(p.pix_code, /^00020126/);
  const n = calls.length;
  await pay();
  assert.equal(calls.length, n + 1, 'a chave Pix já lida não é buscada de novo');
});

test('falha do servidor é repetida; recusa fica registrada com o motivo e sem dados do comprador', async () => {
  breakNext = { status: 500 };
  assert.match((await pay()).pix_code, /^00020126/);
  breakNext = { status: 400, json: { errors: [{ code: 'invalid_value', description: 'Valor recusado para Rita Lima' }] } };
  const n = calls.length;
  const lines = await quiet(() => assert.rejects(pay(), /Não foi possível gerar o Pix/));
  assert.equal(calls.length, n + 1);
  assert.match(lines[0], /400 .*invalid_value Valor recusado/);
  assert.doesNotMatch(lines[0], /Rita/);
});

test('aviso com a senha certa confirma uma vez; sem ela é recusado', async () => {
  const p = await pay();
  const qr = await refOf(p.id);
  received(qr);
  assert.equal(await notify('PAYMENT_RECEIVED', qr, ''), 401);
  assert.equal(await notify('PAYMENT_RECEIVED', qr, '0'.repeat(64)), 401);
  assert.equal(await statusOf(p.id), 'pending');
  assert.equal(await notify('PAYMENT_RECEIVED', qr), 200);
  assert.equal(await statusOf(p.id), 'paid');
  const balance = await d.ledger.getBalanceCents(merchant.id);
  assert.equal(await notify('PAYMENT_RECEIVED', qr), 200);
  assert.equal(await d.ledger.getBalanceCents(merchant.id), balance, 'aviso repetido não credita de novo');
  assert.equal(await notify('PAYMENT_RECEIVED', null), 200, 'cobrança feita à mão no Asaas não é nossa');
});

test('aviso sem dinheiro na conta, estornado, de outro meio ou com outro valor não dá baixa', async () => {
  for (const over of [null, { status: 'AWAITING_RISK_ANALYSIS' }, { status: 'REFUNDED' }, { billingType: 'BOLETO' }, { value: 1 }]) {
    const p = await pay();
    const qr = await refOf(p.id);
    if (over) received(qr, over);
    assert.equal(await notify('PAYMENT_RECEIVED', qr), 200);
    assert.equal(await statusOf(p.id), 'pending', JSON.stringify(over));
  }
});

test('consulta fora do ar: responde 503 para o Asaas avisar de novo, e a consulta sozinha confirma depois', async () => {
  const p = await pay();
  const qr = await refOf(p.id);
  received(qr);
  breakNext = { status: 500 };
  await quiet(async () => assert.equal(await notify('PAYMENT_RECEIVED', qr), 503));
  assert.equal(await statusOf(p.id), 'pending');
  await d.payments.reconcileProviderPayments();
  assert.equal(await statusOf(p.id), 'paid');
});

test('estorno e contestação ficam registrados e não mexem no saldo', async () => {
  const p = await pay();
  const balance = await d.ledger.getBalanceCents(merchant.id);
  assert.equal(await notify('PAYMENT_REFUNDED', await refOf(p.id)), 200);
  assert.ok(await d.db.db().first("SELECT 1 AS x FROM audit_logs WHERE action = 'payment.dispute' AND target = ?", [p.id]));
  assert.equal(await d.ledger.getBalanceCents(merchant.id), balance);
});

test('muitas consultas seguidas viram uma só, e o limite é respeitado', async () => {
  const id = await refOf((await pay()).id);
  let n = calls.length;
  for (let i = 0; i < 5; i++) await asaas.getCharge(id);
  assert.equal(calls.length, n + 1);
  const fresh = make();
  breakNext = { status: 429, headers: { 'ratelimit-reset': '30' } };
  await assert.rejects(fresh.getCharge(id, true));
  n = calls.length;
  await assert.rejects(fresh.getCharge(id, true), /limite/);
  assert.equal(calls.length, n);
});

test('ligar no painel cadastra o aviso uma vez só; o vendedor vê apenas "Adquirente 4"', async () => {
  const efi = { name: 'efi', capabilities: asaas.capabilities, createCharge: async (i: any) => ({ providerChargeId: i.txid, copyPaste: 'PIX-efi' }), getCharge: async () => ({ state: 'pending' }) };
  d.partners.setPixProviderForTests(efi, [asaas]);
  await d.db.db().run("INSERT INTO users (id, email, password_hash, name, role, created_at) VALUES ('adm', 'dono@t.test', 'x', 'Dono', 'admin', '2026-01-01')");
  assert.deepEqual((await d.routes.listPixRoutes(merchant.id)).routes.map((r: any) => r.id), ['1'], 'nova: o vendedor nem vê até a equipe ligar');
  assert.equal(await d.routes.setPixRouteOn('4', true, 'adm'), 'Asaas');
  assert.deepEqual([hooks.length, hooks[0].url, hooks[0].email, hooks[0].events[0]], [1, 'https://loja.teste/api/webhooks/asaas', 'dono@t.test', 'PAYMENT_RECEIVED']);
  assert.equal(await notify('PAYMENT_RECEIVED', null, hooks[0].authToken), 200);
  hooks[0].interrupted = true;
  await d.routes.setPixRouteOn('4', false, 'adm');
  await d.routes.setPixRouteOn('4', true, 'adm');
  assert.deepEqual([hooks.length, hooks[0].interrupted], [1, false], 'ligar de novo reativa a fila parada');
  const { routes } = await d.routes.listPixRoutes(merchant.id);
  assert.deepEqual(routes.map((r: any) => [r.label, r.needsPayer, r.needsPhone]), [['Adquirente 1', false, false], ['Adquirente 4', false, false]]);
  assert.doesNotMatch(JSON.stringify(routes), /asaas/i);
  await d.routes.choosePixRoute(merchant.id, '4', 'u');
  assert.match((await pay({ keepSale: true })).pix_code, /^00020126/);
});

test('conta recusada não liga; só o aviso com falha não impede', async () => {
  await d.routes.setPixRouteOn('4', false, 'adm');
  const fresh = make();
  d.partners.setPixProviderForTests({ name: 'efi', capabilities: asaas.capabilities }, [fresh]);
  breakNext = { status: 401 };
  await quiet(() => assert.rejects(d.routes.setPixRouteOn('4', true, 'adm'), /não aceitou a chave/));
  assert.equal((await d.routes.platformPixRoutes()).at(-1).on, false);
  await fresh.prepare('dono@t.test');
  breakNext = { status: 500 };
  const lines = await quiet(() => d.routes.setPixRouteOn('4', true, 'adm'));
  assert.match(lines[0], /Aviso de pagamento do Asaas não cadastrado/);
  assert.equal((await d.routes.platformPixRoutes()).at(-1).on, true);
  d.partners.setPixProviderForTests(asaas);
});

test('chave de testes do Asaas é recusada, e o saque continua desligado', async () => {
  assert.equal(d.mod.asaasConfigFromEnv({}), null);
  await quiet(async () => assert.equal(d.mod.asaasConfigFromEnv({ ASAAS_API_KEY: '$aact_hmlg_abc' }), null));
  await assert.rejects(asaas.payout(), /não está disponível/);
});
