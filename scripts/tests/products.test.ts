import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'athenys-products-')), 'products.db');
process.env.PIX_KEY = 'athenys@teste.com.br';

let d: any;
let pr: any;
let ck: any;
let merchantId = '';
const adminId = 'usr_admin_p';

before(async () => {
  d = {
    db: require('../../src/lib/db'),
    users: require('../../src/lib/domain/users'),
    merchants: require('../../src/lib/domain/merchants'),
    payments: require('../../src/lib/domain/payments'),
  };
  pr = require('../../src/lib/domain/products');
  ck = require('../../src/lib/domain/checkout');
  await d.db.migrate();
  const email = 'produtos@athenys.test';
  const { merchantId: mid } = await d.users.registerMerchant({ name: 'Loja Produtos', email, password: 'senha12345' });
  merchantId = mid;
  await d.db.db().run(`INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('${adminId}', 'adm@p.test', 'Adm', 'x', 'admin', '2026-01-01')`);
  await d.merchants.updateProfile(merchantId, { brandName: 'Loja Produtos', legalName: 'Produtos LTDA', document: '11222333000181', website: '', phone: '', withdrawalPixKey: email });
  await d.merchants.submitForReview(await d.users.getMerchantById(merchantId));
  await d.merchants.reviewMerchant(merchantId, 'approve', adminId, '');
});

test('produto digital cria link de checkout com o mesmo preço', async () => {
  const p = await pr.createProduct(merchantId, { kind: 'digital', name: 'Curso Pro', price: '197,00', accessUrl: 'https://membros.exemplo.com' }, adminId);
  assert.equal(p.kind, 'digital');
  assert.equal(p.price_cents, 19700);
  const link = await d.db.db().first('SELECT * FROM payment_links WHERE id = ?', [p.link_id]);
  assert.equal(link.amount_cents, 19700);
  assert.equal(link.name, 'Curso Pro');

  await pr.updateProduct(merchantId, p.id, { kind: 'physical', name: 'Curso Pro 2', price: '297,00', accessUrl: '' }, adminId);
  const after = await pr.getProduct(merchantId, p.id);
  assert.equal(after.kind, 'digital', 'tipo não muda na edição');
  const link2 = await d.db.db().first('SELECT * FROM payment_links WHERE id = ?', [p.link_id]);
  assert.equal(link2.amount_cents, 29700);

  await pr.setProductActive(merchantId, p.id, false, adminId);
  const link3 = await d.db.db().first('SELECT active FROM payment_links WHERE id = ?', [p.link_id]);
  assert.equal(link3.active, 0);
});

test('valida entradas do produto', () => {
  assert.throws(() => pr.cleanProductInput({ kind: 'x', name: 'Ok', price: '10' }), /físico ou digital/);
  assert.throws(() => pr.cleanProductInput({ kind: 'digital', name: 'Ok', price: '10', accessUrl: 'javascript:alert(1)' }), /http/);
  assert.throws(() => pr.cleanProductInput({ kind: 'physical', name: 'Ok', price: '10', stock: '-1' }), /Estoque/);
  const c = pr.cleanProductInput({ kind: 'physical', name: 'Camisa', price: '89,90', shipping: '19,90', stock: '3' });
  assert.equal(c.shipping_cents, 1990);
  assert.equal(c.stock, 3);
});

test('produto físico: estoque baixa ao pagar e esgota', async () => {
  const p = await pr.createProduct(merchantId, { kind: 'physical', name: 'Camisa', price: '89,90', shipping: '10,00', stock: '1' }, adminId);
  const merchant = await d.users.getMerchantById(merchantId);
  const { payment } = await d.payments.createPayment(merchant, { amountCents: 9990, customerName: 'Comprador', paymentLinkId: p.link_id, actor: { type: 'public' } });
  const ship = pr.cleanShippingInput({ phone: '(11) 98888-7777', zip: '01001-000', street: 'Praça da Sé', number: '1', complement: '', district: 'Sé', city: 'São Paulo', state: 'sp' });
  await pr.saveShipping(payment.id, p, ship);
  assert.equal(await d.payments.markPaid(payment.id, 'simulation'), true);
  const after = await pr.getProduct(merchantId, p.id);
  assert.equal(after.stock, 0);
  assert.equal(pr.isSoldOut(after), true);
  const orders = await pr.listPaidShippingOrders(merchantId);
  assert.equal(orders.length, 1);
  assert.equal(orders[0].state, 'SP');
  await pr.markShipped(merchantId, payment.id, 'BR123', adminId);
  assert.equal((await pr.getShipping(payment.id)).tracking_code, 'BR123');
  assert.throws(() => pr.cleanShippingInput({ ...ship, zip: '123', phone: '', complement: '' }), /CEP/);
});

test('extras do checkout: limites e depoimentos', async () => {
  const p = await pr.createProduct(merchantId, { kind: 'digital', name: 'E-book', price: '27' }, adminId);
  await ck.saveCheckoutExtras(merchantId, p.link_id, {
    bannerUrl: '', timerMinutes: '15', timerText: 'Só hoje', guaranteeDays: '7',
    testimonials: [{ name: 'Ana', text: 'Ótimo' }, { name: '', text: 'sem nome' }],
    showSalesCount: true, requirePhone: true, requireDocument: false,
  }, adminId);
  const e = await ck.getCheckoutExtras(p.link_id);
  assert.equal(e.timer_minutes, 15);
  assert.equal(e.guarantee_days, 7);
  assert.equal(e.testimonials.length, 1);
  assert.equal(e.require_phone, true);
  assert.throws(() => ck.cleanExtrasInput({ bannerUrl: 'http://x.com/a.jpg', timerMinutes: '', timerText: '', guaranteeDays: '', testimonials: [], showSalesCount: false, requirePhone: false, requireDocument: false }), /https/);
  assert.throws(() => ck.cleanExtrasInput({ bannerUrl: '', timerMinutes: '999', timerText: '', guaranteeDays: '', testimonials: [], showSalesCount: false, requirePhone: false, requireDocument: false }), /Contador/);
  assert.equal(await ck.recentSalesCount(p.link_id), 0);
});
