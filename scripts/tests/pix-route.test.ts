import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'athenys-rota-')), 'rota.db');
process.env.PIX_KEY = 'chacalpay@teste.com.br';
process.env.PIX_ALLOW_WITHOUT_SPLIT = 'true';
delete process.env.PIX_PROVIDER;

let d: any;
let a: any;
let b: any;
const paid = new Set<string>();
const asked: string[] = [];
const CPF = '52998224725';

/** Parceiro falso: anota as cobranças e responde se foram pagas. */
const partner = (name: string, needsPayer: boolean) => ({
  name,
  needsPayer,
  capabilities: { subaccount: false, split: false, payout: false },
  createSubaccount: async () => ({ ref: 'x' }),
  createCharge: async (i: any) => ({ providerChargeId: `${name}:${i.txid}`, copyPaste: `PIX-${name}` }),
  getCharge: async (id: string) => {
    asked.push(name);
    return { state: paid.has(id) ? 'paid' : 'pending', amountCents: 4990 };
  },
  payout: async () => ({ ref: 'x' }),
});
const efi = partner('efi', false);
const eleva = partner('eleva', true);

const full = { customerName: 'Rita Lima', customerEmail: 'rita@t.test', customerDocument: CPF, actor: { type: 'public' } };
const pay = async (m: any, over = {}) => (await d.payments.createPayment(m, { amountCents: 4990, ...full, ...over })).payment;
const loja = async (n: number, document: string) => {
  const r = await d.users.registerMerchant({ name: `Loja ${n}`, email: `l${n}@t.test`, password: 'senha12345', personType: 'pj', document, legalName: `Loja ${n} Ltda`, responsibleName: 'Ana Souza', phone: '31999990000' });
  await d.db.db().run("UPDATE merchants SET status = 'approved' WHERE id = ?", [r.merchantId]);
  return d.db.db().first('SELECT * FROM merchants WHERE id = ?', [r.merchantId]);
};

before(async () => {
  d = {
    db: require('../../src/lib/db'),
    users: require('../../src/lib/domain/users'),
    payments: require('../../src/lib/domain/payments'),
    api: require('../../src/lib/domain/checkout-api'),
    links: require('../../src/lib/domain/links'),
    partners: require('../../src/lib/providers'),
    routes: require('../../src/lib/domain/pix-route'),
  };
  await d.db.migrate();
  await d.db.db().run("INSERT INTO settings (key, value) VALUES ('pix_new_accounts', 'all')");
  [a, b] = [await loja(1, '11222333000181'), await loja(2, '11444777000161')];
  d.partners.setPixProviderForTests(efi, [eleva]);
});

test('quem não escolhe usa a padrão, e a escolha de uma conta não muda a da outra', async () => {
  assert.equal((await pay(a)).pix_code, 'PIX-efi');
  await d.routes.savePixOrder(a.id, ['2'], 'u');
  assert.equal((await pay(a)).pix_code, 'PIX-eleva');
  assert.equal((await pay(b)).pix_code, 'PIX-efi');
  assert.equal((await d.routes.pixNeeds(a.id)).payer, true);
  assert.equal((await d.routes.pixNeeds(b.id)).payer, false);
  const { routes, current } = await d.routes.listPixRoutes(a.id);
  assert.deepEqual(routes.map((r: any) => r.label), ['Adquirente 2', 'Adquirente 1'], 'a escolhida vem primeiro');
  assert.equal(current, '2');
  assert.doesNotMatch(JSON.stringify(routes), /ef[ií]|eleva/i, 'o nome da instituição não chega ao vendedor');
});

test('no checkout e no painel a escolha vale sempre: sem CPF ou e-mail, avisa em vez de sair por outra', async () => {
  const n = await d.db.db().first('SELECT COUNT(*) AS n FROM payments');
  await assert.rejects(pay(a, { customerDocument: null }), /CPF ou CNPJ válido/);
  await assert.rejects(pay(a, { customerDocument: '52998224724', actor: { type: 'merchant' } }), /CPF ou CNPJ válido/);
  await assert.rejects(pay(a, { customerEmail: null }), /Informe o e-mail/);
  assert.deepEqual(await d.db.db().first('SELECT COUNT(*) AS n FROM payments'), n);
});

test('pela API, sem ninguém para preencher, a venda sai pela padrão em vez de ser recusada', async () => {
  const api = { keepSale: true, actor: { type: 'api' } };
  assert.equal((await pay(a, { ...api, customerDocument: null })).pix_code, 'PIX-efi');
  assert.equal((await pay(a, { ...api, customerEmail: null })).pix_code, 'PIX-efi');
  assert.equal((await pay(a, api)).pix_code, 'PIX-eleva');
});

test('link que já estava ativo segue a troca, nos dois sentidos', async () => {
  const link = await d.links.createPaymentLink(b.id, 'Camiseta', '', 4990, 'u');
  const buy = async () => (await pay(b, { paymentLinkId: link })).pix_code;
  assert.equal(await buy(), 'PIX-efi');
  await d.routes.savePixOrder(b.id, ['2'], 'u');
  assert.equal(await buy(), 'PIX-eleva');
  await d.routes.savePixOrder(b.id, ['1'], 'u');
  assert.equal(await buy(), 'PIX-efi');
});

test('pedido da API aberto antes da troca passa a pedir o CPF e sai pela nova', async () => {
  const s = await d.api.createCheckout(b, { items: [{ name: 'Poltrona', amount: 4990 }], collect: { customer: false, document: false }, customer: { name: 'Rita Lima', email: 'rita@t.test' } });
  assert.equal((await d.api.getCheckout(s.id)).order.ask.document, false);
  await d.routes.savePixOrder(b.id, ['2'], 'u');
  assert.equal((await d.api.getCheckout(s.id)).order.ask.document, true);
  const form = new FormData();
  await assert.rejects(d.api.payCheckout(s.id, form, {}), /CPF ou CNPJ/);
  form.set('document', CPF);
  assert.equal((await d.api.payCheckout(s.id, form, {})).pix_code, 'PIX-eleva');
  await d.routes.savePixOrder(b.id, ['1'], 'u');
});

test('o checkout da API pede o CPF só para quem está na Eleva', async () => {
  const body = { items: [{ name: 'Poltrona', amount: 4990 }], collect: { customer: false, document: false }, customer: { name: 'Rita Lima', email: 'rita@t.test' } };
  assert.equal((await d.api.createCheckout(a, body)).order.ask.document, true);
  assert.equal((await d.api.createCheckout(b, body)).order.ask.document, false);
});

test('ao trocar de rota, o Pix que já existia é confirmado onde nasceu', async () => {
  const p = await pay(a);
  const ref = await d.db.db().first('SELECT provider_charge_id AS id FROM payment_provider_refs WHERE payment_id = ?', [p.id]);
  await d.routes.savePixOrder(a.id, ['1'], 'u');
  assert.equal((await pay(a)).pix_code, 'PIX-efi');
  asked.length = 0;
  paid.add(ref.id);
  assert.equal(await d.payments.checkProviderPayment(p.id), true);
  assert.deepEqual(asked, ['eleva']);
  assert.equal((await d.db.db().first('SELECT status FROM payments WHERE id = ?', [p.id])).status, 'paid');
  assert.equal(await d.routes.routeOfPayment(p.id), 'Adquirente 2');
});

test('rota desligada pela plataforma aparece em manutenção e volta para a padrão, e religada volta a valer', async () => {
  await d.routes.savePixOrder(a.id, ['2'], 'u');
  await d.routes.setPixRouteOn('2', false, 'adm');
  assert.equal((await pay(a)).pix_code, 'PIX-efi');
  const seen = await d.routes.listPixRoutes(a.id);
  assert.deepEqual([seen.current, seen.paused, seen.routes.map((r: any) => r.on)], ['1', '2', [false, true]]);
  assert.deepEqual(await d.routes.acquirerNotice(a.id), { label: 'Adquirente 2', using: 'Adquirente 1' });
  assert.equal(await d.routes.acquirerNotice(b.id), null);
  await assert.rejects(d.routes.savePixOrder(b.id, ['2'], 'u'), /não está disponível/);
  await d.routes.setPixRouteOn('2', true, 'adm');
  assert.equal((await pay(a)).pix_code, 'PIX-eleva');
  assert.deepEqual((await d.routes.platformPixRoutes()).map((r: any) => [r.id, r.on, r.merchants]), [['1', true, 2], ['2', true, 2]]);
});

test('desligar a padrão leva todos para a outra, e a última ligada não pode ser desligada', async () => {
  await assert.rejects(d.routes.savePixOrder(a.id, ['outra'], 'u'), /não está disponível/);
  await d.routes.savePixOrder(b.id, ['1'], 'u');
  await d.routes.setPixRouteOn('1', false, 'adm');
  assert.equal((await pay(b)).pix_code, 'PIX-eleva');
  assert.equal((await d.routes.pixNeeds(b.id)).payer, true, 'o checkout passa a pedir CPF e e-mail');
  assert.deepEqual(await d.routes.acquirerNotice(b.id), { label: 'Adquirente 1', using: 'Adquirente 2' });
  await assert.rejects(pay(b, { keepSale: true, actor: { type: 'api' }, customerDocument: null }), /CPF ou CNPJ/, 'a desligada não recebe nem a venda da API');
  await assert.rejects(d.routes.setPixRouteOn('2', false, 'adm'), /única adquirente ligada/);
  await d.routes.setPixRouteOn('1', true, 'adm');
  assert.equal((await pay(b)).pix_code, 'PIX-efi');
});

test('conversão: Pix pagos entre os encerrados, sem contar o que ainda dá para pagar', async () => {
  await d.db.db().run("UPDATE payments SET created_at = '2020-01-01T00:00:00.000Z'");
  await d.db.db().run("UPDATE payment_provider_refs SET created_at = '2020-01-01T00:00:00.000Z'");
  assert.equal((await d.routes.listPixRoutes(b.id)).routes[0].stats.rate, null, 'venda com mais de 30 dias não conta');
  const make = async (m: any, state: 'paid' | 'expired' | 'open') => {
    const p = await pay(m);
    if (state === 'paid') await d.db.db().run("UPDATE payments SET status = 'paid', paid_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at, '+90 seconds') WHERE id = ?", [p.id]);
    if (state === 'expired') await d.db.db().run("UPDATE payments SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?", [p.id]);
  };
  for (const s of ['paid', 'paid', 'paid', 'expired', 'open'] as const) await make(b, s);
  for (const s of ['paid', 'expired'] as const) await make(a, s);
  const [one, two] = (await d.routes.listPixRoutes(b.id)).routes.map((r: any) => r.stats);
  assert.equal(one.rate, 0.75);
  assert.deepEqual([one.own, Math.round(one.seconds), one.few], [{ paid: 3, total: 4 }, 90, true]);
  assert.equal(two.rate, 0.5);
  assert.doesNotMatch(JSON.stringify(two), /total":[1-9]|cents|day/, 'os totais da plataforma não chegam ao vendedor');
  await make(a, 'expired');
  assert.deepEqual((await d.routes.acquirerHealth()).map((r: any) => [r.rate! < 0.4, r.low, r.few, r.day.total]), [[false, false, true, 4], [true, true, true, 3]]);
  assert.deepEqual(two.own, { paid: 0, total: 0 });
});

test('se as chaves da rota escolhida sumirem, a venda sai pela padrão', async () => {
  d.partners.setPixProviderForTests(efi);
  assert.equal((await pay(a)).pix_code, 'PIX-efi');
  d.partners.setPixProviderForTests(null);
  assert.deepEqual(await d.routes.listPixRoutes(a.id), { routes: [], current: null, paused: null, auto: false });
});
