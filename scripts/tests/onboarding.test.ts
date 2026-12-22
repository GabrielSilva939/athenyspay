import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'chacalpay-onboard-')), 'onboard.db');
process.env.PIX_KEY = 'chacalpay@teste.com.br';

let db: any;
let users: any;
let links: any;
let merchantId = '';
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);

before(async () => {
  db = require('../../src/lib/db');
  users = require('../../src/lib/domain/users');
  links = require('../../src/lib/domain/links');
  await db.migrate();
  const r = await users.registerMerchant({ name: 'Loja Bloqueada', email: 'bloqueada@t.test', password: 'senha12345', personType: 'pf', document: '11144477735', responsibleName: 'Ana Pereira', phone: '31988887777' });
  merchantId = r.merchantId;
});

test('sem aprovação não cria link de pagamento (quando a aprovação é exigida)', async () => {
  process.env.REQUIRE_DOCUMENTS = '1';
  try {
    await assert.rejects(links.createPaymentLink(merchantId, 'Curso', 'Teste', 10000, 'usr_x'), /aprovado/);
    const count = await db.db().first('SELECT COUNT(*) AS n FROM payment_links WHERE merchant_id = ?', [merchantId]);
    assert.equal(count.n, 0);
  } finally {
    delete process.env.REQUIRE_DOCUMENTS;
  }
});

test('modo de teste: sem documentos cria link, mas não saca', async () => {
  const id = await links.createPaymentLink(merchantId, 'Curso teste', 'Teste', 10000, 'usr_x');
  assert.ok(id);
  const ledger = require('../../src/lib/domain/ledger');
  const m = await users.getMerchantById(merchantId);
  await assert.rejects(ledger.requestWithdrawal(m, 1000, 'bloqueada@t.test'), /aprovado/);
  m.status = 'suspended';
  assert.equal(users.canOperate(m), false);
});

test('com aprovação o link é criado', async () => {
  await db.db().run("UPDATE merchants SET status = 'approved' WHERE id = ?", [merchantId]);
  const id = await links.createPaymentLink(merchantId, 'Curso', 'Teste', 10000, 'usr_x');
  assert.ok(id);
  await db.db().run("UPDATE merchants SET status = 'incomplete' WHERE id = ?", [merchantId]);
});

test('JPEG pequeno é aceito como documento de conta PF', async () => {
  const m = await db.db().first('SELECT * FROM merchants WHERE id = ?', [merchantId]);
  const kyc = require('../../src/lib/domain/kyc');
  const id = await kyc.uploadKycFile(m, 'doc_frente', 'frente.jpg', JPEG, 'usr_x');
  assert.ok(id);
});
