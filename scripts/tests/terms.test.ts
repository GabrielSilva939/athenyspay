import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'chacalpay-terms-')), 'terms.db');
process.env.PIX_KEY = 'chacalpay@teste.com.br';

let d: any;
let t: any;
let ledger: any;
let merchantId = '';
let adminId = '';

before(async () => {
  d = {
    db: require('../../src/lib/db'),
    users: require('../../src/lib/domain/users'),
    merchants: require('../../src/lib/domain/merchants'),
    payments: require('../../src/lib/domain/payments'),
  };
  t = require('../../src/lib/domain/terms');
  ledger = require('../../src/lib/domain/ledger');
  await d.db.migrate();
  const r = await d.users.registerMerchant({ name: 'Loja Termos', email: 'termos@chacalpay.test', password: 'senha12345' });
  merchantId = r.merchantId;
  adminId = 'usr_admin_terms';
  await d.db.db().run("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, 'adm-terms@t.test', 'Adm', 'x', 'admin', '2026-01-01')", [adminId]);
  await d.merchants.updateProfile(merchantId, { brandName: 'Loja Termos', legalName: 'Termos LTDA', document: '11222333000181', website: '', phone: '', withdrawalPixKey: 'termos@chacalpay.test' });
  await d.merchants.submitForReview(await d.users.getMerchantById(merchantId));
  await d.merchants.reviewMerchant(merchantId, 'approve', adminId, '');
});

async function merchant() {
  return d.users.getMerchantById(merchantId);
}

test('taxa padrão do Pix é 7,77% + R$ 3,80 e prazo é D+0', async () => {
  const terms = await t.resolveTerms(merchantId, 'pix');
  assert.equal(terms.source, 'merchant');
  assert.equal(terms.feeBps, 777);
  assert.equal(terms.fixedFeeCents, 380);
  assert.equal(terms.releaseDays, 0);
});

test('métodos não disponíveis não podem ser configurados', async () => {
  await assert.rejects(t.setMethodTerms(merchantId, 'cartao', { feeBps: 300, fixedFeeCents: 0, releaseDays: 0 }, adminId), /ainda não está disponível/);
  await assert.rejects(t.setMethodTerms(merchantId, 'nada', { feeBps: 300, fixedFeeCents: 0, releaseDays: 0 }, adminId), /desconhecido/);
});

test('valores fora da faixa são recusados', async () => {
  await assert.rejects(t.setMethodTerms(merchantId, 'pix', { feeBps: 2001, fixedFeeCents: 0, releaseDays: 0 }, adminId), /Taxa percentual/);
  await assert.rejects(t.setMethodTerms(merchantId, 'pix', { feeBps: 100, fixedFeeCents: 10001, releaseDays: 0 }, adminId), /Taxa fixa/);
});

test('não há retenção de saldo: prazo diferente de D+0 é recusado', async () => {
  await assert.rejects(t.setMethodTerms(merchantId, 'pix', { feeBps: 100, fixedFeeCents: 0, releaseDays: 2 }, adminId), /D\+0/);
});

test('cobrança paga entra no saldo sacável na hora, sem retenção', async () => {
  const { payment } = await d.payments.createPayment(await merchant(), { amountCents: 20000, customerName: 'Cliente Pago', actor: { type: 'merchant' } });
  // 7,77% de 20000 = 1554, + 380 = 1934
  assert.equal(payment.fee_cents, 1934);
  await d.payments.markPaid(payment.id, 'simulation');
  assert.equal(await ledger.heldCents(merchantId), 0);
  assert.equal(await ledger.getAvailableBalanceCents(merchantId), await ledger.getBalanceCents(merchantId));
  const rows = await d.db.db().all('SELECT * FROM payment_releases WHERE payment_id = ?', [payment.id]);
  assert.equal(rows.length, 0);
});

test('saque mínimo de R$ 50,00', async () => {
  await assert.rejects(ledger.requestWithdrawal(await merchant(), 4999, 'termos@chacalpay.test'), /mínimo é R\$\s50,00/);
});

test('saque debita o valor mais taxa de R$ 10,00 e exige saldo para os dois', async () => {
  const before = await ledger.getAvailableBalanceCents(merchantId);
  const id = await ledger.requestWithdrawal(await merchant(), 5000, 'termos@chacalpay.test');
  assert.equal(await ledger.getAvailableBalanceCents(merchantId), before - 5000 - 1000);
  // Rejeição devolve valor e taxa
  await ledger.reviewWithdrawal(id, 'reject', adminId, 'teste');
  assert.equal(await ledger.getAvailableBalanceCents(merchantId), before);
  // Saldo exato do valor, sem cobrir a taxa, é recusado
  await assert.rejects(ledger.requestWithdrawal(await merchant(), before - 500, 'termos@chacalpay.test'), /taxa de R\$\s10,00/);
});

test('pagamento com prazo zero não cria retenção', async () => {
  await t.setMethodTerms(merchantId, 'pix', { feeBps: 777, fixedFeeCents: 380, releaseDays: 0 }, adminId);
  const { payment } = await d.payments.createPayment(await merchant(), { amountCents: 5000, customerName: 'Imediato', actor: { type: 'merchant' } });
  await d.payments.markPaid(payment.id, 'simulation');
  const rows = await d.db.db().all('SELECT * FROM payment_releases WHERE payment_id = ?', [payment.id]);
  assert.equal(rows.length, 0);
});
