import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'athenys-eleva-')), 'eleva.db');
process.env.PIX_KEY = 'chacalpay@teste.com.br';
process.env.ELEVA_API_TOKEN = 'token-de-teste';
process.env.ELEVA_CLIENT_ID = 'cli-teste';
process.env.APP_URL = 'https://loja.teste';
process.env.PIX_ALLOW_WITHOUT_SPLIT = 'true';
delete process.env.PIX_PROVIDER;

/** Servidor falso com o formato da documentação da Eleva (API REST v1). */
const charges = new Map<string, any>();
const keys = new Map<string, string>();
let calls: { method: string; url: string; headers: http.IncomingHttpHeaders; body: any }[] = [];
let breakNext: number | null = null;
let server: http.Server;
let d: any;
let merchant: any;
let eleva: any;
const CPF = '52998224725';
const buyer = { customerName: 'Rita Lima', customerEmail: 'rita@t.test', customerDocument: CPF, actor: { type: 'public' } };

before(async () => {
  server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : null;
      calls.push({ method: req.method!, url: req.url!, headers: req.headers, body });
      const send = (status: number, json: unknown, headers = {}) => res.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(json));
      if (req.headers.authorization !== 'Bearer token-de-teste' || req.headers['x-client-id'] !== 'cli-teste') return send(401, { success: false });
      if (breakNext) {
        const s = breakNext;
        breakNext = null;
        // A cobrança é criada, mas a resposta falha: o caso em que repetir sem a mesma chave cobraria duas vezes.
        if (s === 500 && req.method === 'POST') make(req.headers['idempotency-key'] as string, body);
        return send(s, { success: false }, s === 429 ? { 'retry-after': '30' } : {});
      }
      if (req.method === 'POST' && req.url === '/payments/pix') {
        if (body.payer_cpf === '11144477735') return send(422, { success: false, errors: { payer_cpf: ['CPF inválido'] } });
        if (body.amount === 4) return send(422, { success: false, error_code: 'provider_rejected', message: `Pagador ${body.payer_name}, CPF 529.982.247-25 (${body.payer_email}) sem telefone.` }, { 'x-request-id': 'req_abc123' });
        return send(201, { success: true, data: make(req.headers['idempotency-key'] as string, body) });
      }
      const c = charges.get(req.url!.split('/').pop()!);
      return c ? send(200, { success: true, data: c }) : send(404, { success: false });
    });
  });
  const make = (key: string, body: any) => {
    const known = keys.get(key);
    if (known) return charges.get(known);
    const uuid = crypto.randomUUID();
    keys.set(key, uuid);
    charges.set(uuid, { transaction_uuid: uuid, reference: body.reference, amount: body.amount, fee: 1.5, amount_net: body.amount - 1.5, status: 'pending', pix_code: `00020101${uuid}`, expires_at: new Date(Date.now() + body.expires_in * 60_000).toISOString() });
    return charges.get(uuid);
  };
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  d = {
    db: require('../../src/lib/db'),
    users: require('../../src/lib/domain/users'),
    payments: require('../../src/lib/domain/payments'),
    ledger: require('../../src/lib/domain/ledger'),
    api: require('../../src/lib/domain/checkout-api'),
    partners: require('../../src/lib/providers'),
    routes: require('../../src/lib/domain/pix-route'),
    mod: require('../../src/lib/providers/eleva'),
    route: require('../../src/app/api/webhooks/eleva/route'),
  };
  await d.db.migrate();
  await d.db.db().run("INSERT INTO settings (key, value) VALUES ('pix_new_accounts', 'all')");
  const r = await d.users.registerMerchant({ name: 'Loja Eleva', email: 'eleva@t.test', password: 'senha12345', personType: 'pj', document: '11222333000181', legalName: 'Loja Eleva Ltda', responsibleName: 'Ana Souza', phone: '31999990000' });
  await d.db.db().run("UPDATE merchants SET status = 'approved' WHERE id = ?", [r.merchantId]);
  merchant = await d.db.db().first('SELECT * FROM merchants WHERE id = ?', [r.merchantId]);
  eleva = new d.mod.ElevaProvider(d.mod.elevaConfigFromEnv(), `http://127.0.0.1:${(server.address() as any).port}`);
  d.partners.setPixProviderForTests(eleva);
});
after(() => server.close());

const pay = async (over = {}) => (await d.payments.createPayment(merchant, { amountCents: 4990, ...buyer, ...over })).payment;
const refOf = async (id: string) => (await d.db.db().first('SELECT provider_charge_id FROM payment_provider_refs WHERE payment_id = ?', [id])).provider_charge_id;
const statusOf = async (id: string) => (await d.db.db().first('SELECT status FROM payments WHERE id = ?', [id])).status;
const notify = (event: string, uuid: string, { token = 'token-de-teste', at = Math.floor(Date.now() / 1000) } = {}) => {
  const raw = JSON.stringify({ id: crypto.randomUUID(), event, data: { transaction_uuid: uuid, status: 'completed', amount: 49.9 } });
  const v1 = crypto.createHmac('sha256', token).update(`${at}.${raw}`).digest('hex');
  return d.route.POST(new Request('https://loja.teste/api/webhooks/eleva', { method: 'POST', body: raw, headers: { 'x-webhook-signature-v2': `t=${at},v1=${v1}` } })).then((r: Response) => r.status);
};

test('cobrança sai com os dados do comprador, em reais, e com o vencimento da Eleva', async () => {
  const p = await pay({ metadata: { phone: '31999990000' } });
  const { body, headers } = calls.at(-1)!;
  assert.equal(body.amount, 49.9);
  assert.deepEqual([body.payer_name, body.payer_email, body.payer_cpf, body.payer_phone], ['Rita Lima', 'rita@t.test', CPF, '31999990000']);
  assert.equal(body.webhook_url, 'https://loja.teste/api/webhooks/eleva');
  assert.equal(headers['idempotency-key'], p.pix_txid);
  assert.match(p.pix_code, /^00020101/);
  assert.equal(p.expires_at, charges.get(await refOf(p.id)).expires_at);
});

test('sem e-mail ou com CPF errado, avisa antes de chamar a Eleva', async () => {
  const n = calls.length;
  await assert.rejects(pay({ customerEmail: null }), /Informe o e-mail/);
  await assert.rejects(pay({ customerDocument: null }), /CPF ou CNPJ válido/);
  await assert.rejects(pay({ customerDocument: '52998224724' }), /CPF ou CNPJ válido/);
  assert.equal(calls.length, n);
  await assert.rejects(pay({ customerDocument: '11144477735' }), /CPF ou CNPJ inválido/);
});

test('recusa da adquirente fica registrada com o motivo, sem os dados do comprador', async () => {
  const lines: string[] = [];
  const original = console.error;
  console.error = (...a: unknown[]) => void lines.push(a.join(' '));
  try {
    await assert.rejects(pay({ amountCents: 400, metadata: { phone: '123' } }), /Não foi possível gerar o Pix/);
  } finally {
    console.error = original;
  }
  assert.equal('payer_phone' in calls.at(-1)!.body, false, 'telefone incompleto não é enviado');
  assert.match(lines[0], /422 .*provider_rejected.*req_abc123.*sem telefone/);
  assert.doesNotMatch(lines[0], /Rita|Lima|rita@|529|247/);
});

test('resposta perdida: repete com a mesma chave e não cria duas cobranças', async () => {
  const before = charges.size;
  breakNext = 500;
  const p = await pay();
  assert.equal(charges.size, before + 1);
  const [a, b] = calls.slice(-2);
  assert.equal(a.headers['idempotency-key'], b.headers['idempotency-key']);
  assert.equal(p.status, 'pending');
});

test('aviso assinado confirma o pagamento; sem assinatura válida, nada acontece', async () => {
  const p = await pay();
  const uuid = await refOf(p.id);
  charges.get(uuid).status = 'completed';
  assert.equal(await notify('deposit.completed', uuid, { token: 'outro' }), 401);
  assert.equal(await notify('deposit.completed', uuid, { at: Math.floor(Date.now() / 1000) - 600 }), 401);
  assert.equal(await statusOf(p.id), 'pending');
  assert.equal(await notify('deposit.completed', uuid), 204);
  assert.equal(await statusOf(p.id), 'paid');
  const balance = await d.ledger.getBalanceCents(merchant.id);
  assert.equal(await notify('deposit.completed', uuid), 204);
  assert.equal(await d.ledger.getBalanceCents(merchant.id), balance, 'aviso repetido não credita de novo');
});

test('aviso de pago sem o pagamento na consulta não dá baixa; valor diferente também não', async () => {
  const p = await pay();
  const uuid = await refOf(p.id);
  assert.equal(await notify('deposit.completed', uuid), 204);
  assert.equal(await statusOf(p.id), 'pending');
  Object.assign(charges.get(uuid), { status: 'completed', amount: 1 });
  await notify('deposit.completed', uuid);
  assert.equal(await statusOf(p.id), 'pending');
});

test('consulta fora do ar: responde 503 para a Eleva avisar de novo', async () => {
  const p = await pay();
  const uuid = await refOf(p.id);
  breakNext = 500;
  assert.equal(await notify('deposit.completed', uuid), 503);
  assert.equal(await statusOf(p.id), 'pending');
});

test('Pix pago depois de vencer aqui vira venda quando a Eleva confirma', async () => {
  const p = await pay();
  const uuid = await refOf(p.id);
  await d.payments.expirePayment(p.id);
  charges.get(uuid).status = 'completed';
  assert.equal(await notify('deposit.completed', uuid), 204);
  assert.equal(await statusOf(p.id), 'paid');
});

test('contestação fica registrada e não mexe no saldo', async () => {
  const p = await pay();
  const uuid = await refOf(p.id);
  const balance = await d.ledger.getBalanceCents(merchant.id);
  assert.equal(await notify('transaction.chargeback', uuid), 204);
  const log = await d.db.db().first("SELECT details FROM audit_logs WHERE action = 'payment.dispute' AND target = ?", [p.id]);
  assert.match(log.details, /transaction\.chargeback/);
  assert.equal(await d.ledger.getBalanceCents(merchant.id), balance);
});

test('muitas consultas seguidas viram uma só, e o limite da Eleva é respeitado', async () => {
  const fresh = new d.mod.ElevaProvider(d.mod.elevaConfigFromEnv(), (eleva as any).baseUrl);
  const uuid = await refOf((await pay()).id);
  let n = calls.length;
  for (let i = 0; i < 5; i++) await fresh.getCharge(uuid);
  assert.equal(calls.length, n + 1);
  breakNext = 429;
  await assert.rejects(fresh.getCharge(uuid, true));
  n = calls.length;
  await assert.rejects(fresh.getCharge(uuid, true), /limite/);
  assert.equal(calls.length, n, 'espera o prazo pedido antes de chamar de novo');
});

test('checkout da API pede o e-mail e o CPF que a loja não enviou', async () => {
  const body = { items: [{ name: 'Poltrona', amount: 4990 }], collect: { customer: false, document: false }, customer: { name: 'Rita Lima' } };
  const missing = await d.api.createCheckout(merchant, body);
  assert.deepEqual([missing.order.ask.customer, missing.order.ask.document], [true, true]);
  const full = await d.api.createCheckout(merchant, { ...body, customer: { name: 'Rita Lima', email: 'rita@t.test', document: CPF } });
  assert.deepEqual([full.order.ask.customer, full.order.ask.document], [false, false]);
});

test('ao trocar de parceiro, o Pix aberto no anterior ainda é conferido nele', async () => {
  d.partners.setPixProviderForTests(undefined);
  assert.equal(d.partners.getPixProvider(), null, 'sem PIX_PROVIDER, a Eleva continua desligada mesmo com as chaves');
  assert.equal((await d.routes.pixNeeds(merchant.id)).payer, false);
  assert.equal(d.partners.pixProviderNamed('eleva').name, 'eleva');
  assert.equal(d.partners.pixProviderNamed('desconhecido'), null);
  process.env.PIX_PROVIDER = 'eleva';
  assert.equal(d.partners.getPixProvider().name, 'eleva');
  assert.equal((await d.routes.pixNeeds(merchant.id)).payer, true);
  delete process.env.PIX_PROVIDER;
  d.partners.setPixProviderForTests(eleva);
});

test('saque continua desligado', async () => {
  await assert.rejects(eleva.payout(), /não está disponível/);
  await assert.rejects(d.ledger.requestWithdrawal(merchant, 10000, 'chave@teste.com'), /aguardando a integração de saque/);
});
