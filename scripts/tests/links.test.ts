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
    images: require('../../src/lib/domain/images'),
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

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const extras = (p: object) => ({ bannerUrl: '', timerMinutes: '', timerText: '', guaranteeDays: '', testimonials: [], showSalesCount: false, requirePhone: false, requireDocument: false, ...p });

test('foto e banner enviados aparecem no checkout e na lista', async () => {
  const id = await create('Com foto');
  const photo = await d.images.saveCheckoutImage(merchantId, id, png);
  const banner = await d.images.saveCheckoutImage(merchantId, id, png);
  assert.match(photo, /^\/api\/public\/checkout-imagem\/img_[a-f0-9]{24}$/);
  assert.equal((await d.images.getCheckoutImage(photo.split('/').pop())).mime, 'image/png');
  assert.equal((await d.checkout.getCheckoutExtras(id)).image_url, null, 'só vale depois de salvar');

  await d.checkout.saveCheckoutExtras(merchantId, id, extras({ imageUrl: photo, bannerUrl: banner }), actor);
  let e = await d.checkout.getCheckoutExtras(id);
  assert.deepEqual([e.image_url, e.banner_url], [photo, banner]);
  assert.equal((await summary(id)).image_url, photo);

  await d.checkout.saveCheckoutExtras(merchantId, id, extras({}), actor);
  e = await d.checkout.getCheckoutExtras(id);
  assert.deepEqual([e.image_url, e.banner_url], [photo, null], 'sem o campo, a foto fica');
  await d.checkout.saveCheckoutExtras(merchantId, id, extras({ imageUrl: '' }), actor);
  assert.equal((await d.checkout.getCheckoutExtras(id)).image_url, null);

  await d.links.deletePaymentLink(merchantId, id, actor);
  assert.equal(await d.images.getCheckoutImage(photo.split('/').pop()), undefined, 'as imagens saem junto com o link');
});

test('a foto do link vale mesmo sem outra configuração salva', async () => {
  const id = await create('Só foto');
  await d.images.setLinkPhoto(id, 'https://site.com/a.jpg');
  const e = await d.checkout.getCheckoutExtras(id);
  assert.equal(e.image_url, 'https://site.com/a.jpg');
  assert.equal(e.timer_minutes, 0);
  assert.deepEqual(e.testimonials, []);
});

test('imagem de outra loja, arquivo inválido e endereço inseguro são recusados', async () => {
  const id = await create('Protegido');
  await assert.rejects(() => d.images.saveCheckoutImage(otherId, id, png), /não encontrado/);
  await assert.rejects(() => d.images.saveCheckoutImage(merchantId, id, 'data:image/svg+xml;base64,PHN2Zz4='), /Imagem inválida/);
  await assert.rejects(() => d.images.saveCheckoutImage(merchantId, id, `data:image/png;base64,${'A'.repeat(700_000)}`), /grande demais/);
  assert.throws(() => d.checkout.cleanExtrasInput(extras({ imageUrl: 'javascript:alert(1)' })), /Foto/);
});

test('imagens antigas sem uso dão lugar às novas, e as usadas ficam', async () => {
  const id = await create('Muitas');
  const used = await d.images.saveCheckoutImage(merchantId, id, png);
  await d.images.setLinkPhoto(id, used);
  for (let i = 1; i < 30; i++) await d.images.saveCheckoutImage(merchantId, id, png);
  await assert.rejects(() => d.images.saveCheckoutImage(merchantId, id, png), /muitas imagens/);
  await d.db.db().run("UPDATE checkout_images SET created_at = '2026-01-01T00:00:00.000Z' WHERE link_id = ?", [id]);
  await d.images.saveCheckoutImage(merchantId, id, png);
  assert.ok(await d.images.getCheckoutImage(used.split('/').pop()));
  assert.equal((await d.db.db().first('SELECT COUNT(*) AS n FROM checkout_images WHERE link_id = ?', [id])).n, 2);
});
