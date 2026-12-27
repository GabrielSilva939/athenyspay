import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { takeLeadTimer, type Row } from '../../src/lib/checkout-layout';
import { arrivalLabel, choiceFromLink, combinations, deadlineLabel, isOfferSoldOut, maxQuantity, pixDiscount, quoteShipping, suggestEmail, variantQuery } from '../../src/lib/physical';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'athenys-physical-')), 'physical.db');
process.env.PIX_KEY = 'athenys@teste.com.br';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const COR = [{ name: 'Cor', values: [{ label: 'Preto' }, { label: 'Branco' }] }, { name: 'Tamanho', values: [{ label: 'M' }, { label: 'G' }] }];
let d: any;
let ph: any;
let merchantId = '';
const other = 'mer_outra';
const admin = 'usr_admin_f';

async function product(input: Record<string, string> = {}) {
  return d.products.createProduct(merchantId, { kind: 'physical', name: 'Camisa', price: '100,00', shipping: '20,00', ...input }, admin);
}

before(async () => {
  d = {
    db: require('../../src/lib/db'),
    users: require('../../src/lib/domain/users'),
    merchants: require('../../src/lib/domain/merchants'),
    payments: require('../../src/lib/domain/payments'),
    products: require('../../src/lib/domain/products'),
    shell: require('../../src/lib/domain/product-shell'),
    growth: require('../../src/lib/domain/growth'),
    links: require('../../src/lib/domain/links'),
    orders: require('../../src/lib/domain/webhook-orders'),
  };
  ph = require('../../src/lib/domain/physical');
  await d.db.migrate();
  const email = 'fisico@athenys.test';
  merchantId = (await d.users.registerMerchant({ name: 'Loja Física', email, password: 'senha12345' })).merchantId;
  await d.db.db().run(`INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('${admin}', 'adm@f.test', 'Adm', 'x', 'admin', '2026-01-01')`);
  await d.merchants.updateProfile(merchantId, { brandName: 'Loja Física', legalName: 'Física LTDA', document: '11222333000181', website: '', phone: '', withdrawalPixKey: email });
  await d.merchants.submitForReview(await d.users.getMerchantById(merchantId));
  await d.merchants.reviewMerchant(merchantId, 'approve', admin, '');
});

test('fotos: a primeira é a capa, a ordem muda e a imagem antiga é mantida', async () => {
  const p = await product({ imageUrl: 'https://loja.exemplo.com/antiga.jpg' });
  assert.deepEqual((await ph.listPhotos(p)).map((x: any) => x.url), ['https://loja.exemplo.com/antiga.jpg']);
  const two = await ph.addPhoto(merchantId, p.id, PNG, admin);
  assert.equal(two.length, 2);
  assert.equal(two[0].url, 'https://loja.exemplo.com/antiga.jpg');
  const swapped = await ph.orderPhotos(merchantId, p.id, [two[1].id, two[0].id], admin);
  assert.equal((await d.products.getProduct(merchantId, p.id)).image_url, swapped[0].url);
  assert.match(swapped[0].url, /^\/api\/public\/produto-foto\/pht_/);
  assert.equal((await ph.getPhotoFile(swapped[0].id)).mime, 'image/png');
  const left = await ph.removePhoto(merchantId, p.id, swapped[0].id, admin);
  assert.deepEqual(left.map((x: any) => x.url), ['https://loja.exemplo.com/antiga.jpg']);
  assert.equal((await d.products.getProduct(merchantId, p.id)).image_url, 'https://loja.exemplo.com/antiga.jpg');
  await assert.rejects(ph.addPhoto(other, p.id, PNG, admin), /não encontrado/);
  for (let i = 0; i < 7; i++) await ph.addPhoto(merchantId, p.id, PNG, admin);
  await assert.rejects(ph.addPhoto(merchantId, p.id, PNG, admin), /8 fotos/);
});

test('variações: combinações, estoque só do que mudou e valores validados', async () => {
  const p = await product();
  await ph.saveOptions(merchantId, p.id, COR, { 'Preto / M': '3', 'Preto / G': '0' }, admin);
  assert.deepEqual((await ph.getOptions(p.id)).variants, [
    { label: 'Preto / M', stock: 3 }, { label: 'Preto / G', stock: 0 }, { label: 'Branco / M', stock: null }, { label: 'Branco / G', stock: null },
  ]);
  // Uma venda entre abrir e salvar a página não é desfeita.
  await d.db.db().run("UPDATE product_variants SET stock = 2 WHERE product_id = ? AND label = 'Preto / M'", [p.id]);
  await ph.saveOptions(merchantId, p.id, COR, { 'Branco / M': '7' }, admin);
  const after = Object.fromEntries((await ph.getOptions(p.id)).variants.map((v: any) => [v.label, v.stock]));
  assert.deepEqual(after, { 'Preto / M': 2, 'Preto / G': 0, 'Branco / M': 7, 'Branco / G': null });
  assert.equal(ph.cleanOptions([{ name: 'Tam', values: [{ label: '37 / 38' }] }])[0].values[0].label, '37/38');
  assert.throws(() => ph.cleanOptions([{ name: 'Cor', values: [{ label: 'Azul' }, { label: 'azul' }] }]), /repetidos/);
  assert.throws(() => ph.cleanOptions([{ name: 'Cor', values: [] }]), /pelo menos um/);
  await assert.rejects(ph.saveOptions(other, p.id, COR, {}, admin), /não encontrado/);
  await ph.saveOptions(merchantId, p.id, [], {}, admin);
  assert.deepEqual((await ph.getOptions(p.id)).variants, []);
});

test('frete: opções, prazo e frete grátis na mais barata', async () => {
  const p = await product();
  assert.deepEqual((await ph.getShippingSetup(p)).methods.map((m: any) => m.cents), [2000], 'produto antigo segue com o frete fixo');
  const setup = ph.cleanShippingSetup(
    [{ name: 'Expressa', price: '30,00', minDays: '2', maxDays: '4' }, { name: 'Padrão', price: '15,00', minDays: '', maxDays: '10' }],
    '150,00',
  );
  await ph.saveShippingSetup(merchantId, p.id, setup, admin);
  assert.deepEqual(await ph.getShippingSetup(p), setup);
  assert.deepEqual(quoteShipping(setup, 14999).map((m) => m.cents), [3000, 1500]);
  assert.deepEqual(quoteShipping(setup, 15000).map((m) => m.cents), [3000, 0]);
  assert.deepEqual(setup.methods.map(deadlineLabel), ['2 a 4 dias úteis', 'até 10 dias úteis']);
  assert.throws(() => ph.cleanShippingSetup([{ name: 'X', price: '', minDays: '9', maxDays: '2' }], ''), /mínimo/);
  assert.throws(() => ph.cleanShippingSetup([], ''), /pelo menos uma/);
});

test('cidade de saída: aceita sem acento, grava o nome certo e recusa a que não existe', async () => {
  const p = await product();
  const setup = ph.cleanShippingSetup([{ name: 'Padrão', price: '', minDays: '5', maxDays: '8' }], '', { city: ' sao paulo ', uf: 'SP' });
  assert.deepEqual(setup.origin, { city: 'São Paulo', uf: 'SP' });
  await ph.saveShippingSetup(merchantId, p.id, setup, admin);
  assert.deepEqual((await ph.getShippingSetup(p)).origin, setup.origin);
  assert.throws(() => ph.cleanShippingSetup([{ name: 'Padrão', price: '', minDays: '', maxDays: '' }], '', { city: 'Unaí', uf: 'SP' }), /cidade de saída/);
  assert.deepEqual(await ph.getOrderRoute('pay_00000000'), { from: null, to: null, delivery: null });
});

test('pedido: o servidor confere variação, quantidade e frete', async () => {
  const p = await product({ stock: '5' });
  await ph.saveOptions(merchantId, p.id, COR, { 'Preto / M': '3', 'Preto / G': '0' }, admin);
  const offer = await ph.loadPhysicalOffer(p);
  const pick = (quantity: string, values: string[], method = '') => ph.chooseItem(offer, { quantity, values, method }, (q: number) => q * 10000);
  assert.deepEqual(pick('2', ['Preto', 'M']), { quantity: 2, variant: 'Preto / M', method: offer.shipping.methods[0] });
  assert.throws(() => pick('1', ['Preto']), /Tamanho/);
  assert.throws(() => pick('1', ['Roxo', 'M']), /Cor/);
  assert.throws(() => pick('1', ['Preto', 'G']), /esgotado/);
  assert.throws(() => pick('4', ['Preto', 'M']), /Só temos 3/);
  assert.throws(() => pick('6', ['Branco', 'M']), /Só temos 5/);
  assert.throws(() => pick('0', ['Branco', 'M']), /1 a 10/);
  assert.throws(() => pick('1', ['Branco', 'M'], 'f9'), /frete/);
  assert.equal(maxQuantity(offer, 'Branco / M'), 5);
  assert.equal(isOfferSoldOut({ stock: null, variants: combinations(COR as any).map((label) => ({ label, stock: 0 })) }), true);
});

test('venda paga baixa o estoque da variação na quantidade comprada e vai no webhook', async () => {
  const p = await product({ stock: '10' });
  await ph.saveOptions(merchantId, p.id, COR, { 'Preto / M': '3' }, admin);
  const merchant = await d.users.getMerchantById(merchantId);
  const { payment } = await d.payments.createPayment(merchant, {
    amountCents: 22000, customerName: 'Comprador', paymentLinkId: p.link_id, actor: { type: 'public' },
    metadata: { subtotal_cents: '20000', shipping_cents: '2000', quantity: '2', variant: 'Preto / M', shipping_method: 'Padrão' },
  });
  await d.products.saveShipping(payment.id, p, d.products.cleanShippingInput({ phone: '11988887777', zip: '01001000', street: 'Praça da Sé', number: '1', complement: '', district: 'Sé', city: 'São Paulo', state: 'SP' }));
  await ph.saveOrderItem(payment.id, p.id, 10000, { quantity: 2, variant: 'Preto / M', method: { id: 'f1', name: 'Padrão', cents: 2000, minDays: 3, maxDays: 5 } });
  assert.equal(await d.payments.markPaid(payment.id, 'simulation'), true);
  assert.equal(await d.payments.markPaid(payment.id, 'simulation'), false);
  assert.equal((await d.products.getProduct(merchantId, p.id)).stock, 8);
  assert.equal((await ph.getOptions(p.id)).variants[0].stock, 1);
  const [order] = await d.products.listPaidShippingOrders(merchantId);
  assert.equal(order.variant, 'Preto / M');
  assert.equal(order.quantity, 2);
  assert.equal(order.shipping_deadline, '3 a 5 dias úteis');
  const before = await ph.getOrderRoute(payment.id);
  assert.deepEqual([before.from, before.to?.city, before.delivery], [null, 'São Paulo', 'Padrão, 3 a 5 dias úteis'], 'sem cidade de saída, só o destino');
  await ph.saveShippingSetup(merchantId, p.id, ph.cleanShippingSetup([{ name: 'Padrão', price: '20,00', minDays: '3', maxDays: '5' }], '', { city: 'Unaí', uf: 'MG' }), admin);
  assert.equal((await ph.getOrderRoute(payment.id)).from?.uf, 'MG');
});

test('order bump com foto e exclusão do link que o usava', async () => {
  const link = await d.links.createPaymentLink(merchantId, 'Avulso', '', 1000, admin);
  await d.growth.createOrderBump(merchantId, link, 'Moletom', '', '49,90', admin, '/api/public/checkout-imagem/img_x');
  assert.equal((await d.growth.listOrderBumps(link))[0].photo, '/api/public/checkout-imagem/img_x');
  await d.links.deletePaymentLink(merchantId, link, admin);
  assert.equal(await d.db.db().first('SELECT bump_id FROM bump_photos'), undefined);
});

test('a escolha feita na loja chega pelo endereço do checkout', () => {
  const v = (label: string) => ({ label, photo: null });
  const options = [{ name: 'Cor', values: [v('Verde-musgo'), v('Azul céu')] }, { name: 'Tamanho', values: [v('P'), v('P+'), v('38/40')] }];
  // O link que o painel mostra volta sempre para a mesma variação, mesmo com nomes parecidos.
  for (const label of combinations(options)) {
    const query = Object.fromEntries(new URLSearchParams(variantQuery(options, label)));
    assert.equal(choiceFromLink(options, query).values.join(' / '), label);
  }
  assert.equal(variantQuery(options, 'Azul céu / 38/40'), '?cor=azul-ceu&tamanho=38-40');
  assert.deepEqual(choiceFromLink(options, { cor: 'VERDE MUSGO', qtd: '3' }), { values: ['Verde-musgo', null], quantity: 3 });
  assert.deepEqual(choiceFromLink(options, { cor: 'roxo', qtd: '-1' }), { values: [null, null], quantity: null });
  assert.equal(choiceFromLink(options, { qtd: '999' }).quantity, 10);
  assert.deepEqual(choiceFromLink([{ name: 'Cor', values: [v('Única')] }], {}).values, ['Única']);
});

test('logo da loja: envia, troca, mantém ao mudar só a cor e volta para as iniciais', async () => {
  const row = async () => d.users.getMerchantById(merchantId);
  const files = async () => (await d.db.db().all('SELECT id FROM brand_logos WHERE merchant_id = ?', [merchantId])).length;
  await d.merchants.updateBranding(merchantId, '#9c4a2b', PNG);
  const first = (await row()).brand_logo_url;
  assert.match(first, /^\/api\/public\/logo\/logo_[a-f0-9]{24}$/);
  assert.equal((await d.merchants.getBrandLogo(first.split('/').pop())).mime, 'image/png');
  await d.merchants.updateBranding(merchantId, '#112233', undefined);
  assert.equal((await row()).brand_logo_url, first);
  assert.equal((await row()).brand_color, '#112233');
  await d.merchants.updateBranding(merchantId, '#112233', PNG);
  assert.notEqual((await row()).brand_logo_url, first);
  assert.equal(await files(), 1);
  assert.equal(await d.merchants.getBrandLogo(first.split('/').pop()), undefined);
  await assert.rejects(d.merchants.updateBranding(merchantId, '#112233', 'data:image/svg+xml;base64,PHN2Zy8+'));
  await assert.rejects(d.merchants.updateBranding(merchantId, 'vermelho', null), /#RRGGBB/);
  await d.merchants.updateBranding(merchantId, '#112233', null);
  assert.equal((await row()).brand_logo_url, null);
  assert.equal(await files(), 0);
});

test('vantagens do checkout: aviso, desconto no Pix e brinde, só no link da própria loja', async () => {
  const perks = require('../../src/lib/domain/perks');
  const p = await product();
  const input = { notice: '  Troca   grátis ', pixPercent: '10', giftTitle: 'Necessaire', giftPhoto: '', giftFrom: '300,00' };
  assert.deepEqual(await perks.getPerks(p.link_id), { notice: '', pixPercent: 0, gift: null });
  await perks.savePerks(merchantId, p.link_id, input);
  assert.deepEqual(await perks.getPerks(p.link_id), { notice: 'Troca grátis', pixPercent: 10, gift: { title: 'Necessaire', photo: null, fromCents: 30_000 } });
  await perks.savePerks(merchantId, p.link_id, { ...input, giftTitle: '' });
  assert.equal((await perks.getPerks(p.link_id)).gift, null);
  await assert.rejects(perks.savePerks(other, p.link_id, input), /não encontrado/);
  for (const pixPercent of ['51', '-1', '5,5']) assert.throws(() => perks.cleanPerks({ ...input, pixPercent }), /0 a 50/);
  for (const giftFrom of ['', '0,50', 'abc']) assert.throws(() => perks.cleanPerks({ ...input, giftFrom }));
});

test('desconto no Pix nunca deixa os produtos abaixo de R$ 1,00', () => {
  assert.equal(pixDiscount(10, 19_800), 1_980);
  assert.equal(pixDiscount(5, 9_999), 499);
  assert.equal(pixDiscount(0, 19_800), 0);
  assert.equal(pixDiscount(50, 150), 50);
  assert.equal(pixDiscount(50, 100), 0);
});

test('previsão de chegada conta só dias úteis e atravessa o mês', () => {
  const friday = new Date(2027, 0, 8, 12);
  assert.equal(arrivalLabel({ minDays: 1, maxDays: 3 }, friday), '11 a 13 de janeiro');
  assert.equal(arrivalLabel({ minDays: null, maxDays: 1 }, new Date(2027, 0, 9, 12)), 'até 11 de janeiro');
  assert.equal(arrivalLabel({ minDays: 5, maxDays: 20 }, new Date(2027, 0, 11, 12)), '18 de janeiro a 8 de fevereiro');
  // 1º de janeiro de 2027 cai numa sexta.
  assert.equal(arrivalLabel({ minDays: 1, maxDays: 2 }, new Date(2026, 11, 31, 12)), '4 a 5 de janeiro');
  assert.equal(arrivalLabel({ minDays: null, maxDays: null }, friday), null);
});

test('e-mail com o provedor escrito errado ganha sugestão', () => {
  assert.equal(suggestEmail('Ana@gmial.com'), 'ana@gmail.com');
  assert.equal(suggestEmail('ana@hotmail.con'), 'ana@hotmail.com');
  for (const ok of ['ana@gmail.com', 'ana@loja.com.br', 'ana', 'ana@', 'a@b@gmial.com']) assert.equal(suggestEmail(ok), null);
});

test('contador que abre a página montada vira a barra do topo', () => {
  const timer = { id: 'tmr1', type: 'timer' as const, minutes: 15, text: 'Oferta', bg: '', color: '' };
  const text = { id: 'txt1', type: 'text' as const, text: 'Oi', size: 'md' as const, align: 'left' as const, color: '', bg: '', bold: false };
  const rows: Row[] = [{ id: 'r1', kind: 'row', cols: 1, cells: [[timer]] }, { id: 'r2', kind: 'row', cols: 1, cells: [[text]] }];
  const got = takeLeadTimer(rows);
  assert.equal(got.timer?.minutes, 15);
  assert.deepEqual(got.rows.map((r) => r.id), ['r2']);
  assert.deepEqual(takeLeadTimer([rows[1], rows[0]]), { timer: null, rows: [rows[1], rows[0]] });
  assert.deepEqual(takeLeadTimer([]), { timer: null, rows: [] });
});
