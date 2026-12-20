import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'athenys-shell-')), 'shell.db');
process.env.PIX_KEY = 'athenys@teste.com.br';

let d: any;
let pr: any;
let sh: any;
let merchantId = '';
const adminId = 'usr_admin_s';

before(async () => {
  d = {
    db: require('../../src/lib/db'),
    users: require('../../src/lib/domain/users'),
    merchants: require('../../src/lib/domain/merchants'),
    payments: require('../../src/lib/domain/payments'),
  };
  pr = require('../../src/lib/domain/products');
  sh = require('../../src/lib/domain/product-shell');
  await d.db.migrate();
  const email = 'shell@athenys.test';
  const { merchantId: mid } = await d.users.registerMerchant({ name: 'Loja Shell', email, password: 'senha12345' });
  merchantId = mid;
  await d.db.db().run(`INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('${adminId}', 'adm@s.test', 'Adm', 'x', 'admin', '2026-01-01')`);
  await d.merchants.updateProfile(merchantId, { brandName: 'Loja Shell', legalName: 'Shell LTDA', document: '11222333000181', website: '', phone: '', withdrawalPixKey: email });
  await d.merchants.submitForReview(await d.users.getMerchantById(merchantId));
  await d.merchants.reviewMerchant(merchantId, 'approve', adminId, '');
});

test('configurações do produto: padrão, gravação parcial e booleanos', async () => {
  const p = await pr.createProduct(merchantId, { kind: 'digital', name: 'Curso', price: '100' }, adminId);
  const s0 = await sh.getProductSettings(p.id, p.kind);
  assert.equal(s0.guarantee_days, 7);
  assert.equal(s0.coupon_field, true);
  await sh.saveProductSettings(merchantId, p.id, { confirm_email: true, internal_name: 'Curso (interno)' }, adminId);
  await sh.saveProductSettings(merchantId, p.id, { guarantee_days: 14 }, adminId);
  const s = await sh.getProductSettings(p.id);
  assert.equal(s.confirm_email, true);
  assert.equal(s.internal_name, 'Curso (interno)');
  assert.equal(s.guarantee_days, 14);
});

test('ofertas extras têm link próprio, apontam para o produto e baixam o estoque', async () => {
  const p = await pr.createProduct(merchantId, { kind: 'physical', name: 'Caneca', price: '50', stock: '2' }, adminId);
  const offerId = await sh.createOffer(merchantId, p.id, 'Lançamento', '39,90', adminId);
  const offers = await sh.listOffers(p);
  assert.equal(offers.length, 2);
  assert.equal(offers[0].original, true);
  assert.equal(sh.offerLabel(offers[1]), 'Lançamento');
  assert.equal((await pr.getProductByLink(offerId)).id, p.id);
  const merchant = await d.users.getMerchantById(merchantId);
  const { payment } = await d.payments.createPayment(merchant, { amountCents: 3990, customerName: 'Ana', paymentLinkId: offerId, actor: { type: 'public' } });
  await d.payments.markPaid(payment.id, 'simulation');
  assert.equal((await pr.getProduct(merchantId, p.id)).stock, 1);
  await assert.rejects(() => sh.setOfferActive(merchantId, p.id, p.link_id, false, adminId), /oferta original/);
  await sh.setOfferActive(merchantId, p.id, offerId, false, adminId);
  assert.equal((await d.db.db().first('SELECT active FROM payment_links WHERE id = ?', [offerId])).active, 0);
});

test('atualizar produto mantém o link principal em sincronia', async () => {
  const p = await pr.createProduct(merchantId, { kind: 'digital', name: 'E-book', price: '20' }, adminId);
  await sh.updateProductCore(merchantId, p.id, { name: 'E-book Pro', price_cents: 3700 }, adminId);
  const link = await d.db.db().first('SELECT * FROM payment_links WHERE id = ?', [p.link_id]);
  assert.equal(link.name, 'E-book Pro');
  assert.equal(link.amount_cents, 3700);
  await assert.rejects(() => sh.updateProductCore(merchantId, p.id, { price_cents: 10 }, adminId), /valor/);
});

test('imagem: aceita data URL pequeno e recusa outros formatos', async () => {
  const p = await pr.createProduct(merchantId, { kind: 'digital', name: 'Img', price: '20' }, adminId);
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const url = await sh.saveProductImage(merchantId, p.id, png, adminId);
  assert.match(url, new RegExp(`/api/public/produto-imagem/${p.id}`));
  assert.equal((await sh.getProductImage(p.id)).mime, 'image/png');
  await assert.rejects(() => sh.saveProductImage(merchantId, p.id, 'data:text/html;base64,PGI+', adminId), /Imagem inválida/);
  await sh.removeProductImage(merchantId, p.id, adminId);
  assert.equal((await pr.getProduct(merchantId, p.id)).image_url, null);
});

test('vídeo do checkout: YouTube, Vimeo e mp4; o resto é ignorado', () => {
  assert.equal(sh.videoEmbed('https://www.youtube.com/watch?v=dQw4w9WgXcQ').src, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0');
  assert.equal(sh.videoEmbed('https://youtu.be/dQw4w9WgXcQ').type, 'iframe');
  assert.equal(sh.videoEmbed('https://vimeo.com/123456').src, 'https://player.vimeo.com/video/123456');
  assert.equal(sh.videoEmbed('https://cdn.exemplo.com/v.mp4').type, 'video');
  assert.equal(sh.videoEmbed('javascript:alert(1)'), null);
  assert.equal(sh.videoEmbed('https://exemplo.com/pagina'), null);
  assert.equal(sh.cleanWhatsapp('(11) 98888-7777'), '5511988887777');
});
