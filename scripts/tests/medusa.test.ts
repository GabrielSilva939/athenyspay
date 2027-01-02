import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'athenys-medusa-')), 'medusa.db');
process.env.PIX_KEY = 'chacalpay@teste.com.br';
process.env.MEDUSA_API_KEY = 'chave-de-teste';
process.env.APP_URL = 'https://loja.teste';
process.env.PIX_ALLOW_WITHOUT_SPLIT = 'true';
delete process.env.PIX_PROVIDER;

/** Servidor falso com o formato da documentação da Medusa (API v1). */
const sales = new Map<string, any>();
const keys = new Map<string, string>();
const calls: { method: string; url: string; body: any }[] = [];
let breakNext: { status: number; json?: unknown } | null = null;
let testMode = false;
let server: http.Server;
let d: any;
let merchant: any;
let medusa: any;
const CPF = '52998224725';
const buyer = { customerName: 'Rita Lima', customerEmail: 'rita@t.test', customerDocument: CPF, metadata: { phone: '(31) 99999-0000' }, actor: { type: 'public' } };

before(async () => {
  const make = (body: any) => {
    const known = keys.get(body.idempotencyKey);
    if (known) return sales.get(known);
    const id = crypto.randomUUID();
    keys.set(body.idempotencyKey, id);
    sales.set(id, { id, valor: body.valor.toFixed(2), status: testMode ? 'aprovado' : 'pendente', metodo: 'PIX', simulada: testMode });
    return sales.get(id);
  };
  server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : null;
      calls.push({ method: req.method!, url: req.url!, body });
      const send = (status: number, json: unknown) => res.writeHead(status, { 'content-type': 'application/json', 'retry-after': '30' }).end(JSON.stringify(json));
      if (req.headers.authorization !== 'Bearer chave-de-teste') return send(401, { message: 'API Key inválida' });
      if (breakNext) {
        const b = breakNext;
        breakNext = null;
        // A venda é criada, mas a resposta falha: o caso em que repetir sem a mesma chave cobraria duas vezes.
        if (b.status === 500 && body) make(body);
        return send(b.status, b.json ?? null);
      }
      if (req.method === 'POST' && req.url === '/pagamentos') {
        const venda = make(body);
        return send(201, { venda, valorLiquido: body.valor - 1, pixPendente: !testMode, pixCopiaECola: `00020126${venda.id}`, pixExpiresAt: new Date(Date.now() + 1_800_000).toISOString() });
      }
      const s = sales.get(req.url!.split('/').pop()!);
      return s ? send(200, s) : send(404, { message: 'Não encontrado' });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  d = {
    db: require('../../src/lib/db'),
    users: require('../../src/lib/domain/users'),
    payments: require('../../src/lib/domain/payments'),
    ledger: require('../../src/lib/domain/ledger'),
    recovery: require('../../src/lib/domain/recovery'),
    api: require('../../src/lib/domain/checkout-api'),
    partners: require('../../src/lib/providers'),
    routes: require('../../src/lib/domain/pix-route'),
    mod: require('../../src/lib/providers/medusa'),
    route: require('../../src/app/api/webhooks/medusa/route'),
  };
  await d.db.migrate();
  await d.db.db().run("INSERT INTO settings (key, value) VALUES ('pix_new_accounts', 'all')");
  const r = await d.users.registerMerchant({ name: 'Loja Medusa', email: 'medusa@t.test', password: 'senha12345', personType: 'pj', document: '11222333000181', legalName: 'Loja Medusa Ltda', responsibleName: 'Ana Souza', phone: '31999990000' });
  await d.db.db().run("UPDATE merchants SET status = 'approved' WHERE id = ?", [r.merchantId]);
  merchant = await d.db.db().first('SELECT * FROM merchants WHERE id = ?', [r.merchantId]);
  medusa = new d.mod.MedusaProvider(d.mod.medusaConfigFromEnv(), `http://127.0.0.1:${(server.address() as any).port}`);
  d.partners.setPixProviderForTests(medusa);
});
after(() => server.close());

const pay = async (over = {}) => (await d.payments.createPayment(merchant, { amountCents: 4990, ...buyer, ...over })).payment;
const refOf = async (id: string) => (await d.db.db().first('SELECT provider_charge_id FROM payment_provider_refs WHERE payment_id = ?', [id])).provider_charge_id;
const statusOf = async (id: string) => (await d.db.db().first('SELECT status FROM payments WHERE id = ?', [id])).status;
const postbackOf = (txid: string) => d.mod.medusaPostbackUrl(d.mod.medusaConfigFromEnv(), txid);
const notify = (evento: string, vendaId: string, url: string) =>
  d.route.POST(new Request(url, { method: 'POST', body: JSON.stringify({ evento, dados: { vendaId, status: 'aprovado' } }) })).then((r: Response) => r.status);
const quiet = async (fn: () => Promise<unknown>) => {
  const lines: string[] = [];
  const original = console.error;
  console.error = (...a: unknown[]) => void lines.push(a.join(' '));
  try { await fn(); } finally { console.error = original; }
  return lines;
};

test('cobrança sai com todos os dados que a Medusa exige e o vencimento dela', async () => {
  const p = await pay();
  const { body } = calls.at(-1)!;
  assert.deepEqual([body.clienteNome, body.clienteEmail, body.clienteCpf, body.clienteTelefone], ['Rita Lima', 'rita@t.test', CPF, '31999990000']);
  assert.deepEqual([body.valor, body.metodo, body.idempotencyKey], [49.9, 'PIX', p.pix_txid]);
  assert.equal(body.metadata.postback_url, postbackOf(p.pix_txid));
  assert.match(p.pix_code, /^00020126/);
  assert.ok(Date.parse(p.expires_at) > Date.now());
});

test('sem celular, e-mail ou CPF, avisa antes de chamar a Medusa', async () => {
  const n = calls.length;
  await assert.rejects(pay({ metadata: {} }), /celular/);
  await assert.rejects(pay({ metadata: { phone: '9999' } }), /celular/);
  await assert.rejects(pay({ customerEmail: null }), /e-mail/);
  await assert.rejects(pay({ customerDocument: null }), /CPF ou CNPJ válido/);
  assert.equal(calls.length, n);
});

test('celular recusado vira aviso claro; outra recusa fica registrada sem os dados do comprador', async () => {
  breakNext = { status: 422, json: { code: 'PAYER_PHONE_INVALID', message: 'Telefone inválido' } };
  await quiet(() => assert.rejects(pay(), /Confira o celular/));
  const n = calls.length;
  breakNext = { status: 502, json: { message: `Todos falharam para Rita Lima, 529.982.247-25` } };
  const lines = await quiet(() => assert.rejects(pay(), /Não foi possível gerar o Pix/));
  assert.equal(calls.length, n + 1, 'recusa da própria Medusa não é repetida');
  assert.match(lines[0], /502 .*Todos falharam/);
  assert.doesNotMatch(lines[0], /Rita|529/);
});

test('resposta perdida: repete com a mesma chave e não cria duas vendas', async () => {
  const before = sales.size;
  breakNext = { status: 500 };
  await pay();
  assert.equal(sales.size, before + 1);
});

test('venda do Modo Teste nunca vira cobrança nem pagamento', async () => {
  testMode = true;
  await quiet(() => assert.rejects(pay(), /Não foi possível gerar o Pix/));
  testMode = false;
  const p = await pay();
  const id = await refOf(p.id);
  Object.assign(sales.get(id), { status: 'aprovado', simulada: true });
  assert.equal(await notify('payment.approved', id, postbackOf(p.pix_txid)), 204);
  assert.equal(await statusOf(p.id), 'pending');
});

test('aviso no endereço certo confirma uma vez; endereço inventado é recusado', async () => {
  const p = await pay();
  const id = await refOf(p.id);
  sales.get(id).status = 'aprovado';
  assert.equal(await notify('payment.approved', id, 'https://loja.teste/api/webhooks/medusa'), 401);
  assert.equal(await notify('payment.approved', id, `https://loja.teste/api/webhooks/medusa?r=${p.pix_txid}&k=${'0'.repeat(64)}`), 401);
  assert.equal(await statusOf(p.id), 'pending');
  assert.equal(await notify('payment.approved', id, postbackOf(p.pix_txid)), 204);
  assert.equal(await statusOf(p.id), 'paid');
  const balance = await d.ledger.getBalanceCents(merchant.id);
  assert.equal(await notify('payment.approved', id, postbackOf(p.pix_txid)), 204);
  assert.equal(await d.ledger.getBalanceCents(merchant.id), balance, 'aviso repetido não credita de novo');
});

test('aviso sem pagamento na consulta, ou com outro valor, não dá baixa', async () => {
  const p = await pay();
  const id = await refOf(p.id);
  assert.equal(await notify('payment.approved', id, postbackOf(p.pix_txid)), 204);
  assert.equal(await statusOf(p.id), 'pending');
  Object.assign(sales.get(id), { status: 'aprovado', valor: '1.00' });
  await notify('payment.approved', id, postbackOf(p.pix_txid));
  assert.equal(await statusOf(p.id), 'pending');
});

test('consulta fora do ar: responde 503 para a Medusa avisar de novo', async () => {
  const p = await pay();
  const id = await refOf(p.id);
  breakNext = { status: 500 };
  await quiet(async () => assert.equal(await notify('payment.approved', id, postbackOf(p.pix_txid)), 503));
  assert.equal(await statusOf(p.id), 'pending');
});

test('sem nenhum aviso, a consulta confirma o pagamento', async () => {
  const p = await pay();
  sales.get(await refOf(p.id)).status = 'aprovado';
  await d.payments.reconcileProviderPayments();
  assert.equal(await statusOf(p.id), 'paid');
});

test('estorno fica registrado e não mexe no saldo', async () => {
  const p = await pay();
  const balance = await d.ledger.getBalanceCents(merchant.id);
  assert.equal(await notify('payment.refunded', await refOf(p.id), postbackOf(p.pix_txid)), 204);
  assert.ok(await d.db.db().first("SELECT 1 AS x FROM audit_logs WHERE action = 'payment.dispute' AND target = ?", [p.id]));
  assert.equal(await d.ledger.getBalanceCents(merchant.id), balance);
});

test('muitas consultas seguidas viram uma só, e o limite é respeitado', async () => {
  const id = await refOf((await pay()).id);
  let n = calls.length;
  for (let i = 0; i < 5; i++) await medusa.getCharge(id);
  assert.equal(calls.length, n + 1);
  const fresh = new d.mod.MedusaProvider(d.mod.medusaConfigFromEnv(), (medusa as any).baseUrl);
  breakNext = { status: 429 };
  await assert.rejects(fresh.getCharge(id, true));
  n = calls.length;
  await assert.rejects(fresh.getCharge(id, true), /limite/);
  assert.equal(calls.length, n);
});

test('checkout da API pede o celular quando a loja não enviou', async () => {
  const body = { items: [{ name: 'Curso', amount: 4990 }], collect: { customer: false, document: false } };
  const customer = { name: 'Rita Lima', email: 'rita@t.test', document: CPF };
  const missing = await d.api.getCheckout((await d.api.createCheckout(merchant, { ...body, customer })).id);
  assert.deepEqual([missing.order.ask.customer, missing.order.ask.document, missing.needsPhone], [true, false, true]);
  const full = await d.api.createCheckout(merchant, { ...body, customer: { ...customer, phone: '31999990000' } });
  assert.deepEqual([full.order.ask.customer, full.order.ask.document], [false, false]);
  const form = new FormData();
  form.set('name', 'Rita Lima');
  form.set('email', 'rita@t.test');
  await assert.rejects(d.api.payCheckout(missing.id, form, {}), /celular/);
  form.set('phone', '31999990000');
  assert.match((await d.api.payCheckout(missing.id, form, {})).pix_code, /^00020126/);
});

test('entra como Adquirente 3, e a API sem celular usa outra que não exige', async () => {
  const efi = { name: 'efi', capabilities: medusa.capabilities, createCharge: async (i: any) => ({ providerChargeId: i.txid, copyPaste: 'PIX-efi' }), getCharge: async () => ({ state: 'pending' }) };
  d.partners.setPixProviderForTests(efi, [medusa]);
  const seen = async () => (await d.routes.listPixRoutes(merchant.id)).routes.map((r: any) => [r.id, r.on]);
  const team = async () => (await d.routes.platformPixRoutes()).map((r: any) => [r.id, r.on, r.isNew]);
  assert.deepEqual(await seen(), [['1', true]], 'nova: o vendedor nem vê até a equipe ligar');
  assert.deepEqual(await team(), [['1', true, false], ['3', false, true]]);
  await assert.rejects(d.routes.savePixOrder(merchant.id, ['3'], 'u'), /não está disponível/);
  await assert.rejects(d.routes.setPixRouteOn('1', false, 'adm'), /única adquirente ligada/);
  await d.routes.setPixRouteOn('3', true, 'adm');
  await d.routes.setPixRouteOn('3', false, 'adm');
  assert.deepEqual([await seen(), await team()], [[['1', true], ['3', false]], [['1', true, false], ['3', false, false]]], 'depois de ligada uma vez, desligar é manutenção');
  await d.routes.setPixRouteOn('3', true, 'adm');
  await d.routes.setPixRouteOn('1', false, 'adm');
  assert.deepEqual(await seen(), [['1', false], ['3', true]]);
  await d.routes.setPixRouteOn('1', true, 'adm');
  const { routes } = await d.routes.listPixRoutes(merchant.id);
  assert.deepEqual(routes.map((r: any) => [r.id, r.label, r.needsPhone]), [['1', 'Adquirente 1', false], ['3', 'Adquirente 3', true]]);
  assert.doesNotMatch(JSON.stringify(routes), /medusa/i, 'o nome da instituição não chega ao vendedor');
  await d.routes.savePixOrder(merchant.id, ['3'], 'u');
  assert.equal((await d.routes.platformPixRoutes()).at(-1).institution, 'Medusa');
  assert.equal((await pay({ metadata: {}, keepSale: true })).pix_code, 'PIX-efi');
  const p = await pay({ keepSale: true });
  assert.match(p.pix_code, /^00020126/);
  // Cobrança vencida e refeita continua na adquirente escolhida, com o celular da primeira.
  await d.payments.expirePayment(p.id);
  assert.match((await d.recovery.recoverExpiredPayment(merchant, p.id, null)).pix_code, /^00020126/);
  d.partners.setPixProviderForTests(medusa);
});

test('só aparece com a chave configurada, e o saque continua desligado', async () => {
  assert.equal(d.mod.medusaConfigFromEnv({}), null);
  await assert.rejects(medusa.payout(), /não está disponível/);
});
