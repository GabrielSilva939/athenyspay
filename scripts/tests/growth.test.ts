import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'chacalpay-growth-')), 'growth.db');
process.env.PIX_KEY = 'chacalpay@teste.com.br';

let g: any;
let d: any;
let merchantId = '';
let adminId = '';
let linkId = '';

before(async () => {
  d = {
    db: require('../../src/lib/db'),
    users: require('../../src/lib/domain/users'),
    merchants: require('../../src/lib/domain/merchants'),
    links: require('../../src/lib/domain/links'),
    payments: require('../../src/lib/domain/payments'),
  };
  g = require('../../src/lib/domain/growth');
  await d.db.migrate();
  const email = 'growth@chacalpay.test';
  const { merchantId: mid } = await d.users.registerMerchant({ name: 'Loja Growth', email, password: 'senha12345' });
  merchantId = mid;
  await d.db.db().run("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('usr_admin_t', 'adm@t.test', 'Adm', 'x', 'admin', '2026-01-01')");
  adminId = 'usr_admin_t';
  await d.merchants.updateProfile(merchantId, { brandName: 'Loja Growth', legalName: 'Growth LTDA', document: '11222333000181', website: '', phone: '', withdrawalPixKey: email });
  await d.merchants.submitForReview((await d.users.getMerchantById(merchantId)));
  await d.merchants.reviewMerchant(merchantId, 'approve', adminId, '');
  linkId = await d.links.createPaymentLink(merchantId, 'Curso', '', 10000, adminId);
});

test('pixel IDs são validados por provedor', () => {
  assert.equal(g.assertPixelId('meta', '1234567890'), '1234567890');
  assert.throws(() => g.assertPixelId('meta', 'abc'), /ID inválido/);
  assert.equal(g.assertPixelId('google', 'G-ABC1234'), 'G-ABC1234');
  assert.throws(() => g.assertPixelId('google', '<script>'), /ID inválido/);
  assert.equal(g.assertPixelId('tiktok', 'CABCDEFGH123'), 'CABCDEFGH123');
  assert.throws(() => g.assertPixelId('tiktok', "x');alert(1)//"), /ID inválido/);
});

test('cupom percentual e em valor calculam desconto e respeitam limites', async () => {
  await g.createCoupon(merchantId, { code: 'bem10', kind: 'percent', value: '10', maxUses: '1' }, adminId);
  const p = await g.previewCoupon(merchantId, 'BEM10', 10000);
  assert.equal(p.discountCents, 1000);
  assert.equal(p.code, 'BEM10');
  assert.equal(await g.consumeCoupon(p.id), true);
  assert.equal(await g.consumeCoupon(p.id), false, 'segundo uso deve ser recusado');
  await assert.rejects(() => g.previewCoupon(merchantId, 'BEM10', 10000), /limite de usos/);

  await g.createCoupon(merchantId, { code: 'FIXO25', kind: 'amount', value: '25,00' }, adminId);
  const f = await g.previewCoupon(merchantId, 'fixo25', 10000);
  assert.equal(f.discountCents, 2500);
});

test('desconto nunca zera a cobrança (mínimo de R$ 1,00)', async () => {
  await g.createCoupon(merchantId, { code: 'GRANDE', kind: 'amount', value: '500,00' }, adminId);
  const p = await g.previewCoupon(merchantId, 'GRANDE', 1000);
  assert.equal(p.discountCents, 900);
});

test('cupom com código inválido ou duplicado é recusado', async () => {
  await assert.rejects(() => g.createCoupon(merchantId, { code: 'a b', kind: 'percent', value: '5' }, adminId), /Código inválido/);
  await assert.rejects(() => g.createCoupon(merchantId, { code: 'FIXO25', kind: 'amount', value: '5' }, adminId), /Já existe/);
  await assert.rejects(() => g.createCoupon(merchantId, { code: 'PERC', kind: 'percent', value: '95' }, adminId), /1 a 90/);
});

test('order bump soma ao produto e aparece na lista do link', async () => {
  await g.createOrderBump(merchantId, linkId, 'Garantia estendida', '', '19,90', adminId);
  const bumps = await g.listOrderBumps(linkId);
  assert.equal(bumps.length, 1);
  assert.equal(bumps[0].amount_cents, 1990);
  const bump = await g.getOrderBump(linkId, bumps[0].id);
  assert.ok(bump);
  await assert.rejects(() => g.createOrderBump(merchantId, 'lnk_inexistente', 'Oferta', '', '5,00', adminId), /Link não encontrado/);
});

test('pixel salvo pode ser substituído e removido', async () => {
  await g.setPixel(merchantId, 'meta', '1234567890', adminId);
  await g.setPixel(merchantId, 'meta', '9876543210', adminId);
  let rows = await g.listPixels(merchantId);
  assert.equal(rows.filter((r: any) => r.provider === 'meta').length, 1);
  assert.equal(rows.find((r: any) => r.provider === 'meta').pixel_id, '9876543210');
  await g.setPixel(merchantId, 'meta', '', adminId);
  rows = await g.listPixels(merchantId);
  assert.equal(rows.filter((r: any) => r.provider === 'meta').length, 0);
});
