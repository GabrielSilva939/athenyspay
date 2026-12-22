import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Banco temporário isolado para o teste de integração.
const tmpDb = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'chacalpay-test-')), 'test.db');
process.env.DATABASE_PATH = tmpDb;
process.env.PIX_KEY = 'chacalpay@teste.com.br';
process.env.CHACALPAY_SIMULATION = 'true';

// Módulos carregados no before() para manter o teste em CommonJS (sem top-level await).
let crc16: (s: string) => string;
let buildPixCode: (i: any) => string;
let parseBRL: (s: string) => number;
let formatBRL: (c: number) => string;
let hashPassword: (p: string) => string;
let verifyPassword: (p: string, h: string) => boolean;
let signPayload: (s: string, t: number, b: string) => string;
let isValidDocument: (d: string) => boolean;
let assertSafeWebhookUrl: (u: string) => string;
let computeFeeCents: (a: number, b: number, f: number) => number;

before(async () => {
  ({ crc16, buildPixCode } = require('../../src/lib/pix'));
  ({ parseBRL, formatBRL, hashPassword, verifyPassword, signPayload, isValidDocument } = require('../../src/lib/util'));
  ({ assertSafeWebhookUrl } = require('../../src/lib/domain/webhooks'));
  ({ computeFeeCents } = require('../../src/lib/domain/payments'));
});

test('CRC16-CCITT-FALSE confere com o vetor de teste padrão', () => {
  assert.equal(crc16('123456789'), '29B1');
});

test('Pix copia e cola tem estrutura EMV e CRC válido', () => {
  const code = buildPixCode({
    key: 'chacalpay@teste.com.br',
    merchantName: 'Loja Açaí',
    city: 'Belo Horizonte',
    amountCents: 1050,
    txid: 'pay0123456789abcdef',
    description: 'Pedido 1',
  });
  assert.ok(code.startsWith('000201'), 'deve começar com o indicador de formato');
  assert.ok(code.includes('br.gov.bcb.pix'));
  assert.ok(code.includes('540510.50'), 'valor 10.50 no campo 54');
  assert.ok(code.includes('5802BR'));
  assert.ok(code.includes('5909LOJA ACAI'), 'nome sem acentos, em maiúsculas');
  const body = code.slice(0, -4);
  assert.equal(code.slice(-4), crc16(body), 'CRC final confere');
});

test('Pix rejeita valor zero e chave vazia', () => {
  assert.throws(() => buildPixCode({ key: 'x', merchantName: 'a', city: 'b', amountCents: 0, txid: 'abc' }));
  assert.throws(() => buildPixCode({ key: '', merchantName: 'a', city: 'b', amountCents: 100, txid: 'abc' }));
});

test('parseBRL aceita formatos brasileiros', () => {
  assert.equal(parseBRL('10,50'), 1050);
  assert.equal(parseBRL('1.250,00'), 125000);
  assert.equal(parseBRL('R$ 99'), 9900);
  assert.equal(parseBRL('10.5'), 1050);
  assert.throws(() => parseBRL('abc'));
  assert.throws(() => parseBRL('10,555'));
  assert.equal(formatBRL(1050).replace(/\u00a0/g, ' '), 'R$ 10,50');
});

test('senhas são armazenadas com scrypt e verificadas corretamente', () => {
  const h = hashPassword('senha-forte-123');
  assert.ok(h.startsWith('scrypt$'));
  assert.ok(verifyPassword('senha-forte-123', h));
  assert.ok(!verifyPassword('errada', h));
});

test('assinatura de webhook é HMAC-SHA256 de "timestamp.body"', () => {
  const sig = signPayload('whsec_test', 1700000000, '{"a":1}');
  assert.equal(sig.length, 64);
  assert.equal(sig, signPayload('whsec_test', 1700000000, '{"a":1}'));
  assert.notEqual(sig, signPayload('whsec_test', 1700000001, '{"a":1}'));
});

test('webhooks: bloqueia HTTP, localhost e redes privadas (SSRF)', () => {
  assert.equal(assertSafeWebhookUrl('https://exemplo.com.br/hook'), 'https://exemplo.com.br/hook');
  for (const bad of [
    'http://exemplo.com.br/hook',
    'https://localhost/hook',
    'https://127.0.0.1/hook',
    'https://10.0.0.5/hook',
    'https://192.168.1.10/hook',
    'https://169.254.169.254/latest/meta-data',
    'https://[::1]/hook',
    'https://user:pass@exemplo.com.br/hook',
    'ftp://exemplo.com.br',
    'nao-e-url',
  ]) {
    assert.throws(() => assertSafeWebhookUrl(bad), Error, `deveria bloquear ${bad}`);
  }
});

test('taxa: percentual + fixa, limitada ao valor da cobrança', () => {
  assert.equal(computeFeeCents(10000, 399, 100), 399 + 100);
  assert.equal(computeFeeCents(100, 399, 100), 100);
});

test('CPF/CNPJ: validação de tamanho', () => {
  assert.ok(isValidDocument('123.456.789-09'));
  assert.ok(isValidDocument('11.222.333/0001-81'));
  assert.ok(!isValidDocument('123'));
});

/* ---------- Integração: fluxo completo no banco SQLite temporário ---------- */

let domain: any;

before(async () => {
  const dbmod = require('../../src/lib/db');
  await dbmod.migrate();
  domain = {
    users: require('../../src/lib/domain/users'),
    merchants: require('../../src/lib/domain/merchants'),
    payments: require('../../src/lib/domain/payments'),
    ledger: require('../../src/lib/domain/ledger'),
    settings: require('../../src/lib/domain/settings'),
    dbmod,
  };
  await domain.settings.setSetting('pix_key', 'chacalpay@teste.com.br');
});

test('integração: cadastro → aprovação → cobrança → pagamento → saque', async () => {
  const { users, merchants, payments, ledger, dbmod } = domain;
  const admin = await dbmod.db().first("SELECT id FROM users WHERE role = 'admin'");
  assert.equal(admin, undefined, 'banco de teste começa sem admin');

  await dbmod.db().run("INSERT INTO users (id,email,name,password_hash,role,created_at) VALUES ('usr_admin','admin@t.test','Admin','x','admin',datetime('now'))");

  const { merchantId } = await users.registerMerchant({ name: 'Loja Teste', email: 'Loja@Teste.com', password: 'senha12345' });
  await assert.rejects(users.registerMerchant({ name: 'Outra', email: 'loja@teste.com', password: 'senha12345' }), /já está cadastrado/);

  // Login com senha correta e incorreta
  const user = await users.loginUser('loja@teste.com', 'senha12345');
  assert.equal(user.role, 'merchant');
  await assert.rejects(users.loginUser('loja@teste.com', 'errada'), /incorretos/);

  // Sem aprovação não cria cobrança (quando a aprovação é exigida)
  const m0 = (await users.getMerchantById(merchantId))!;
  process.env.REQUIRE_DOCUMENTS = '1';
  await assert.rejects(
    payments.createPayment(m0, { amountCents: 1000, customerName: 'Ana', actor: { type: 'merchant' } }),
    /aprovado/,
  );
  delete process.env.REQUIRE_DOCUMENTS;

  await merchants.updateProfile(merchantId, { brandName: 'Loja Teste', legalName: 'Loja Teste LTDA', document: '11222333000181' });
  await merchants.submitForReview((await users.getMerchantById(merchantId))!);
  await merchants.reviewMerchant(merchantId, 'approve', 'usr_admin');
  const m = (await users.getMerchantById(merchantId))!;
  assert.equal(m.status, 'approved');

  // Cobrança com Idempotency-Key
  const first = await payments.createPayment(m, {
    amountCents: 10000,
    customerName: 'Ana Souza',
    customerEmail: 'ana@exemplo.com',
    idempotencyKey: 'pedido-42',
    actor: { type: 'api' },
  });
  const replay = await payments.createPayment(m, { amountCents: 10000, customerName: 'Ana Souza', idempotencyKey: 'pedido-42', actor: { type: 'api' } });
  assert.equal(first.created, true);
  assert.equal(replay.created, false);
  assert.equal(replay.payment.id, first.payment.id);
  assert.ok(first.payment.pix_code.includes('chacalpay@teste.com.br'));

  const p = first.payment;
  assert.equal(p.status, 'pending');
  assert.equal(p.fee_cents, 777 + 380);

  // Pagamento confirmado: saldo = valor - taxa, e confirmação é idempotente
  assert.equal(await payments.markPaid(p.id, 'simulation'), true);
  assert.equal(await payments.markPaid(p.id, 'simulation'), false);
  assert.equal(await ledger.getBalanceCents(merchantId), 10000 - 1157);

  // Saque: retém valor + taxa de R$ 10; rejeição devolve tudo; aprovação + pagamento consomem
  const wid = await ledger.requestWithdrawal(m, 5000, 'loja@teste.com');
  assert.equal(await ledger.getBalanceCents(merchantId), 10000 - 1157 - 6000);
  await assert.rejects(ledger.requestWithdrawal(m, 999999, 'x'), /insuficiente/);
  await ledger.reviewWithdrawal(wid, 'reject', 'usr_admin', 'teste');
  assert.equal(await ledger.getBalanceCents(merchantId), 10000 - 1157);

  const wid2 = await ledger.requestWithdrawal(m, 5000, 'loja@teste.com');
  await ledger.reviewWithdrawal(wid2, 'approve', 'usr_admin');
  await ledger.reviewWithdrawal(wid2, 'paid', 'usr_admin');
  assert.equal(await ledger.getBalanceCents(merchantId), 10000 - 1157 - 6000);
  await assert.rejects(ledger.reviewWithdrawal(wid2, 'reject', 'usr_admin'), /inválida/);

  // Reembolso: exige saldo suficiente (saldo atual 4501 < 10000 deve ser recusado)
  await assert.rejects(payments.refundPayment(m, p.id, { type: 'merchant' }), /insuficiente/);
  assert.equal(await ledger.getBalanceCents(merchantId), 10000 - 1157 - 6000);

  // Com saldo suficiente, o reembolso devolve o valor bruto
  const { payment: p2 } = await payments.createPayment(m, { amountCents: 20000, customerName: 'Bia', actor: { type: 'merchant' } });
  await payments.markPaid(p2.id, 'simulation');
  const refunded = await payments.refundPayment(m, p2.id, { type: 'merchant', id: merchantId });
  assert.equal(refunded.status, 'refunded');
  // Taxa de 20000 = round(20000 * 777 / 10000) + 380 = 1934 não é devolvida no reembolso
  assert.equal(await ledger.getBalanceCents(merchantId), 10000 - 1157 - 6000 + (20000 - 1934) - 20000);
  await assert.rejects(payments.refundPayment(m, p2.id, { type: 'merchant' }), /Somente cobranças pagas/);
});

test('integração: cobrança vencida expira e não pode ser paga', async () => {
  const { payments, users, dbmod } = domain;
  const m = (await users.getMerchantById((await dbmod.db().first("SELECT id FROM merchants WHERE brand_name = 'Loja Teste'"))!.id))!;
  const { payment } = await payments.createPayment(m, { amountCents: 2000, customerName: 'Vencido', actor: { type: 'merchant' } });
  await dbmod.db().run("UPDATE payments SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?", [payment.id]);
  assert.equal(await payments.markPaid(payment.id, 'simulation'), false);
  const after = await payments.getPaymentForMerchant(m.id, payment.id);
  assert.equal(after.status, 'expired');
});
