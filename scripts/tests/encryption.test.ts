import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'athenys-cofre-')), 'cofre.db');
process.env.DATABASE_PATH = file;
process.env.PIX_KEY = 'chacalpay@teste.com.br';
delete process.env.PIX_PROVIDER;
const KEY = crypto.randomBytes(32).toString('base64');
const OTHER = crypto.randomBytes(32).toString('base64');
const CPF = '52998224725';
const setKey = (k: string | null) => (k ? (process.env.DATA_ENCRYPTION_KEY = k) : delete process.env.DATA_ENCRYPTION_KEY);
let d: any;
let merchant: any;
/** Lê o arquivo do banco direto, sem a camada que abre os dados: é o que um invasor veria. */
const raw = (sql: string): any[] => {
  const conn = new (require('better-sqlite3'))(file, { readonly: true });
  try {
    return conn.prepare(sql).all();
  } finally {
    conn.close();
  }
};
const pay = async () => (await d.payments.createPayment(merchant, { amountCents: 4990, customerName: 'Rita Lima', customerEmail: 'rita@t.test', customerDocument: CPF, metadata: { phone: '31988887777' }, actor: { type: 'public' } })).payment;

before(async () => {
  setKey(null);
  d = {
    db: require('../../src/lib/db'),
    vault: require('../../src/lib/vault'),
    enc: require('../../src/lib/domain/encryption'),
    users: require('../../src/lib/domain/users'),
    payments: require('../../src/lib/domain/payments'),
    webhooks: require('../../src/lib/domain/webhooks'),
  };
  await d.db.migrate();
  const r = await d.users.registerMerchant({ name: 'Loja Cofre', email: 'cofre@t.test', password: 'senha12345', personType: 'pj', document: '11222333000181', legalName: 'Loja Cofre Ltda', responsibleName: 'Ana Souza', phone: '31999990000' });
  await d.db.db().run("UPDATE merchants SET status = 'approved' WHERE id = ?", [r.merchantId]);
  await d.db.db().run("INSERT INTO kyc_files (id, merchant_id, kind, filename, mime, size_bytes, sha256, chunks, created_at) VALUES ('k1', ?, 'selfie', 'a.png', 'image/png', 1, 'x', 60, '2026-01-01')", [r.merchantId]);
  for (let i = 0; i < 60; i++) await d.db.db().run('INSERT INTO kyc_chunks (file_id, seq, data) VALUES (?, ?, ?)', ['k1', i, i ? `pedaco-${i}` : 'A'.repeat(45_000)]);
  merchant = await d.users.getMerchantById(r.merchantId);
});

test('sem a chave tudo continua como antes', async () => {
  const p = await pay();
  await d.enc.checkEncryptionKey();
  assert.equal(raw(`SELECT customer_document AS c FROM payments WHERE id = '${p.id}'`)[0].c, CPF);
  assert.throws(() => d.vault.seal('enc1:000000000000:AAAA', 'street'), /inválido/);
});

test('com a chave, o banco guarda só o texto cifrado e o sistema lê normalmente', async () => {
  setKey(KEY);
  await d.enc.checkEncryptionKey();
  const p = await pay();
  assert.equal(p.customer_document, CPF, 'RETURNING também volta aberto');
  assert.equal(JSON.parse((await d.payments.getPaymentForMerchant(merchant.id, p.id)).metadata).phone, '31988887777');
  const row = raw(`SELECT customer_document, metadata FROM payments WHERE id = '${p.id}'`)[0];
  assert.match(row.customer_document, /^enc1:/);
  assert.doesNotMatch(JSON.stringify(row), /52998224725|31988887777/);
  const hook = await d.webhooks.createEndpoint(merchant.id, 'https://loja.com.br/aviso', ['payment.paid'], 'u');
  assert.match(raw(`SELECT secret FROM webhook_endpoints WHERE id = '${hook.id}'`)[0].secret, /^enc1:/);
  assert.equal((await d.webhooks.listWebhooks(merchant.id)).find((w: any) => w.id === hook.id).secret, hook.secret);
});

test('converte os dados antigos, sem perder nada, e pode repetir', async () => {
  const all = () => d.db.db().all('SELECT file_id, seq, data FROM kyc_chunks ORDER BY seq');
  const before = await all();
  const left = await d.enc.countUnprotected();
  assert.ok(left >= 60);
  assert.deepEqual(await d.enc.protectExisting(), { converted: left, left: 0 });
  assert.deepEqual(await all(), before);
  assert.equal((await d.users.getMerchantById(merchant.id)).document, '11222333000181');
  for (const f of d.vault.SEALED_FIELDS) for (const c of f.columns) for (const r of raw(`SELECT ${c} AS v FROM ${f.table} WHERE ${c} IS NOT NULL AND ${c} <> ''`)) assert.match(r.v, /^enc1:/, `${f.table}.${c}`);
  assert.deepEqual(await d.enc.protectExisting(), { converted: 0, left: 0 });
});

test('dado cifrado copiado para outro campo, ou adulterado, não abre', async () => {
  const sealed = d.vault.seal(CPF, 'customer_document');
  assert.notEqual(sealed, d.vault.seal(CPF, 'customer_document'), 'o mesmo CPF nunca gera o mesmo texto');
  assert.equal(d.vault.unseal(sealed, 'customer_document'), CPF);
  assert.throws(() => d.vault.unseal(sealed, 'street'), /outro campo/);
  assert.throws(() => d.vault.unseal(sealed.slice(0, -6) + (sealed.endsWith('AAAAA=') ? 'BBBBB=' : 'AAAAA='), 'customer_document'));
  // Quem lê o banco não consegue usar um campo livre do site para abrir um valor roubado.
  assert.equal(d.vault.unseal(d.vault.seal(sealed, 'street'), 'street'), sealed);
  assert.deepEqual(d.vault.unsealRow({ customer_name: sealed }), { customer_name: sealed });
});

test('publicação falha se a chave sumir ou for outra; a troca aceita nova,antiga', async () => {
  setKey(null);
  await assert.rejects(d.enc.checkEncryptionKey(), /não está configurada/);
  setKey(OTHER);
  await assert.rejects(d.enc.checkEncryptionKey(), /não está configurada/);
  setKey('curta');
  await assert.rejects(d.enc.checkEncryptionKey(), /curta demais/);
  setKey(`${OTHER},${KEY}`);
  await d.enc.checkEncryptionKey();
  assert.equal((await d.users.getMerchantById(merchant.id)).document, '11222333000181');
  setKey(KEY);
});
