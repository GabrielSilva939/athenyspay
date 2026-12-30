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
    partners: require('../../src/lib/providers'),
    routes: require('../../src/lib/domain/pix-route'),
  };
  await d.db.migrate();
  [a, b] = [await loja(1, '11222333000181'), await loja(2, '11444777000161')];
  d.partners.setPixProviderForTests(efi, [eleva]);
});

test('quem não escolhe usa a padrão, e a escolha de uma conta não muda a da outra', async () => {
  assert.equal((await pay(a)).pix_code, 'PIX-efi');
  await d.routes.choosePixRoute(a.id, 'eleva', 'u');
  assert.equal((await pay(a)).pix_code, 'PIX-eleva');
  assert.equal((await pay(b)).pix_code, 'PIX-efi');
  assert.equal(await d.routes.pixNeedsPayer(a.id), true);
  assert.equal(await d.routes.pixNeedsPayer(b.id), false);
  const { routes, current } = await d.routes.listPixRoutes(a.id);
  assert.deepEqual(routes.map((r: any) => r.label), ['Efí', 'Eleva']);
  assert.equal(current, 'eleva');
});

test('sem CPF ou e-mail, a venda sai pela padrão em vez de ser recusada', async () => {
  assert.equal((await pay(a, { customerDocument: null })).pix_code, 'PIX-efi');
  assert.equal((await pay(a, { customerDocument: '52998224724' })).pix_code, 'PIX-efi');
  assert.equal((await pay(a, { customerEmail: null })).pix_code, 'PIX-efi');
});

test('o checkout da API pede o CPF só para quem está na Eleva', async () => {
  const body = { items: [{ name: 'Poltrona', amount: 4990 }], collect: { customer: false, document: false }, customer: { name: 'Rita Lima', email: 'rita@t.test' } };
  assert.equal((await d.api.createCheckout(a, body)).order.ask.document, true);
  assert.equal((await d.api.createCheckout(b, body)).order.ask.document, false);
});

test('ao trocar de rota, o Pix que já existia é confirmado onde nasceu', async () => {
  const p = await pay(a);
  const ref = await d.db.db().first('SELECT provider_charge_id AS id FROM payment_provider_refs WHERE payment_id = ?', [p.id]);
  await d.routes.choosePixRoute(a.id, 'efi', 'u');
  assert.equal((await pay(a)).pix_code, 'PIX-efi');
  asked.length = 0;
  paid.add(ref.id);
  assert.equal(await d.payments.checkProviderPayment(p.id), true);
  assert.deepEqual(asked, ['eleva']);
  assert.equal((await d.db.db().first('SELECT status FROM payments WHERE id = ?', [p.id])).status, 'paid');
  assert.equal(await d.routes.routeOfPayment(p.id), 'Eleva');
});

test('rota desligada pela plataforma some da escolha e volta para a padrão, e religada volta a valer', async () => {
  await d.routes.choosePixRoute(a.id, 'eleva', 'u');
  await d.routes.setPixRouteOn('eleva', false, 'adm');
  assert.equal((await pay(a)).pix_code, 'PIX-efi');
  const seen = await d.routes.listPixRoutes(a.id);
  assert.deepEqual([seen.current, seen.routes.length], ['efi', 1]);
  await assert.rejects(d.routes.choosePixRoute(b.id, 'eleva', 'u'), /não está disponível/);
  await d.routes.setPixRouteOn('eleva', true, 'adm');
  assert.equal((await pay(a)).pix_code, 'PIX-eleva');
  assert.deepEqual((await d.routes.platformPixRoutes()).map((r: any) => [r.id, r.on, r.merchants]), [['efi', true, 0], ['eleva', true, 1]]);
});

test('rota desconhecida e desligar a padrão são recusados', async () => {
  await assert.rejects(d.routes.choosePixRoute(a.id, 'outra', 'u'), /não está disponível/);
  await assert.rejects(d.routes.setPixRouteOn('efi', false, 'adm'), /padrão não pode/);
});

test('se as chaves da rota escolhida sumirem, a venda sai pela padrão', async () => {
  d.partners.setPixProviderForTests(efi);
  assert.equal((await pay(a)).pix_code, 'PIX-efi');
  d.partners.setPixProviderForTests(null);
  assert.deepEqual(await d.routes.listPixRoutes(a.id), { routes: [], current: null });
});
