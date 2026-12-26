import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'athenys-charges-')), 'charges.db');
process.env.PIX_KEY = 'athenys@teste.com.br';

let db: any;
let pay: any;
let merchantId = '';
let otherId = '';

const charge = async (merchant: string, customerName: string, amountCents: number, createdAt: string) => {
  const users = require('../../src/lib/domain/users');
  const p = (await pay.createPayment(await users.getMerchantById(merchant), { amountCents, customerName, actor: { type: 'public' } })).payment;
  await db.db().run('UPDATE payments SET created_at = ? WHERE id = ?', [createdAt, p.id]);
  return p;
};

before(async () => {
  db = require('../../src/lib/db');
  pay = require('../../src/lib/domain/payments');
  const users = require('../../src/lib/domain/users');
  await db.migrate();
  merchantId = (await users.registerMerchant({ name: 'Loja', email: 'loja@athenys.test', password: 'senha12345' })).merchantId;
  otherId = (await users.registerMerchant({ name: 'Outra', email: 'outra@athenys.test', password: 'senha12345' })).merchantId;
  const paid = await charge(merchantId, 'Ana Lima', 10000, '2026-12-20T12:00:00.000Z');
  await pay.markPaid(paid.id, 'simulation');
  await charge(merchantId, 'Bruno Dias', 5000, '2026-12-21T12:00:00.000Z');
  await charge(merchantId, 'Ana Souza', 7000, '2026-12-22T12:00:00.000Z');
  await charge(otherId, 'Ana de Outra Loja', 99900, '2026-12-22T12:00:00.000Z');
});

test('os totais por status somam só a loja e respeitam busca e período', async () => {
  const all = await pay.paymentTotals({ merchantId });
  assert.deepEqual([all.paid.count, all.paid.amountCents, all.pending.count, all.pending.amountCents, all.expired.count], [1, 10000, 2, 12000, 0]);
  assert.ok(all.paid.feeCents > 0);
  const ana = await pay.paymentTotals({ merchantId, search: 'ana' });
  assert.deepEqual([ana.paid.count, ana.pending.count, ana.pending.amountCents], [1, 1, 7000]);
  const day = await pay.paymentTotals({ merchantId, createdFrom: '2026-12-21T00:00:00.000Z', createdTo: '2026-12-21T23:59:59.999Z' });
  assert.deepEqual([day.paid.count, day.pending.count, day.pending.amountCents], [0, 1, 5000]);
});

test('a paginação segue da mais nova para a mais antiga, sem repetir', async () => {
  const names = async (offset: number) => (await pay.listPayments({ merchantId, limit: 2, offset })).map((p: any) => p.customer_name);
  assert.deepEqual(await names(0), ['Ana Souza', 'Bruno Dias']);
  assert.deepEqual(await names(2), ['Ana Lima']);
  assert.deepEqual(await names(4), []);
});
