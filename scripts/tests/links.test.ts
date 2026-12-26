import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'athenys-links-')), 'links.db');
process.env.PIX_KEY = 'athenys@teste.com.br';

let d: any;
let merchantId = '';
let otherId = '';
const actor = 'usr_admin_l';

const create = (name: string, cents = 18500) => d.links.createPaymentLink(merchantId, name, '', cents, actor);
const summary = async (id: string) => (await d.links.listLinkSummaries(merchantId)).find((l: any) => l.id === id);
const charge = async (linkId: string) =>
  (await d.payments.createPayment(await d.users.getMerchantById(merchantId), {
    amountCents: 18500, customerName: 'Ana Teste', paymentLinkId: linkId, actor: { type: 'public' },
  })).payment;

before(async () => {
  d = {
    db: require('../../src/lib/db'),
    users: require('../../src/lib/domain/users'),
    links: require('../../src/lib/domain/links'),
    growth: require('../../src/lib/domain/growth'),
    checkout: require('../../src/lib/domain/checkout'),
    products: require('../../src/lib/domain/products'),
    payments: require('../../src/lib/domain/payments'),
  };
  await d.db.migrate();
  await d.db.db().run("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, 'adm@l.test', 'Adm', 'x', 'admin', '2026-01-01')", [actor]);
  merchantId = (await d.users.registerMerchant({ name: 'Loja Links', email: 'links@athenys.test', password: 'senha12345' })).merchantId;
  otherId = (await d.users.registerMerchant({ name: 'Outra Loja', email: 'outra@athenys.test', password: 'senha12345' })).merchantId;
});

test('a lista traz vendas, ofertas e produto de cada link', async () => {
  const id = await create('Mentoria');
  await d.growth.createOrderBump(merchantId, id, 'Aula extra', '', '19,90', actor);
  const pay = await charge(id);
  assert.deepEqual([(await summary(id)).payment_count, (await summary(id)).paid_count, (await summary(id)).bump_count], [1, 0, 1]);
  await d.db.db().run("UPDATE payments SET status = 'paid' WHERE id = ?", [pay.id]);
  assert.equal((await summary(id)).paid_count, 1);
  assert.equal((await summary(id)).product_id, null);
  assert.deepEqual(await d.links.listLinkSummaries(otherId), []);
});

test('repetidos: desativa só os iguais sem cobrança e mantém o que já foi usado', async () => {
  const ids: string[] = [];
  for (let i = 0; i < 4; i++) ids.push(await create('Par de Projetor'));
  const outroPreco = await create('Par de Projetor', 9900);
  await charge(ids[1]);
  assert.equal(await d.links.deactivateRepeatedLinks(merchantId, actor), 3);
  const active = (await d.links.listLinkSummaries(merchantId)).filter((l: any) => l.active && l.name === 'Par de Projetor').map((l: any) => l.id);
  assert.deepEqual(active.sort(), [ids[1], outroPreco].sort());
  assert.equal(await d.links.deactivateRepeatedLinks(merchantId, actor), 0);
});

test('repetidos sem nenhuma cobrança: um continua ativo', async () => {
  for (let i = 0; i < 3; i++) await create('Aula avulsa');
  await d.links.deactivateRepeatedLinks(merchantId, actor);
  const active = (await d.links.listLinkSummaries(merchantId)).filter((l: any) => l.active && l.name === 'Aula avulsa');
  assert.equal(active.length, 1);
});

test('excluir: só link avulso sem cobrança, da própria loja', async () => {
  const id = await create('Descartável');
  await d.growth.createOrderBump(merchantId, id, 'Extra', '', '10,00', actor);
  await d.checkout.saveCheckoutSettings(merchantId, id, { headline: 'Oi', message: '', accentColor: '', successMessage: '' }, actor);
  await assert.rejects(d.links.deletePaymentLink(otherId, id, actor), /não encontrado/);
  await d.links.deletePaymentLink(merchantId, id, actor);
  assert.equal(await summary(id), undefined);

  const used = await create('Usado');
  await charge(used);
  await assert.rejects(d.links.deletePaymentLink(merchantId, used, actor), /já gerou cobranças/);

  const p = await d.products.createProduct(merchantId, { kind: 'digital', name: 'Ebook', description: '', price: '47,00', imageUrl: '', accessUrl: 'https://exemplo.com/a', accessNote: '', sku: '', stock: '', shipping: '', weight: '' }, actor);
  assert.equal((await summary(p.link_id)).product_id, p.id);
  await assert.rejects(d.links.deletePaymentLink(merchantId, p.link_id, actor), /aba Produtos/);
});
