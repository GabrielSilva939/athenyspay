import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'athenys-parceiros-')), 'p.db');
process.env.APP_URL = 'https://loja.teste';
process.env.PIX_KEY = 'athenys@teste.com.br';

// 'server-only' impede importar lib/auth fora do Next; no teste ele vira um módulo vazio.
const serverOnly = require.resolve('server-only');
require.cache[serverOnly] = { id: serverOnly, filename: serverOnly, loaded: true, exports: {} } as any;

/** O que um checkout ou bot usa: a chave do vendedor e o Pix em imagem. */
test('chave do vendedor e QR Code em imagem para checkouts e bots', async () => {
  const dbmod = require('../../src/lib/db');
  await dbmod.migrate();
  const users = require('../../src/lib/domain/users');
  const auth = require('../../src/lib/auth');
  const payments = require('../../src/lib/domain/payments');
  const qr = require('../../src/app/pay/[id]/qr.png/route');
  const db = dbmod.db();
  const { merchantId } = await users.registerMerchant({ name: 'Loja Bot', email: 'bot@teste.com', password: 'senha12345' });
  await db.run("UPDATE merchants SET status = 'approved' WHERE id = ?", [merchantId]);
  const m = (await users.getMerchantById(merchantId))!;
  const ask = (key: string) => auth.authenticateApiRequest(new Request('https://loja.teste/api/v1/payments', { headers: { authorization: `Bearer ${key}` } }));

  const key = await auth.createApiKey(merchantId, 'Bot', 'usr_x', ['payments:write']);
  assert.match(key, /^sk_live_[A-Za-z0-9_-]{20,}$/);
  assert.equal((await ask(key)).merchant.id, merchantId);

  // Chave criada antes da troca do nome continua entrando.
  const old = `sk_test_${crypto.randomBytes(24).toString('base64url')}`;
  await db.run("UPDATE api_keys SET key_hash = ? WHERE merchant_id = ?", [crypto.createHash('sha256').update(old).digest('hex'), merchantId]);
  assert.equal((await ask(old)).merchant.id, merchantId);
  await assert.rejects(ask(key), /inválida/);
  await assert.rejects(ask(old.replace('sk_test_', 'sk_outra_')), /formato inválido/);

  const { payment } = await payments.createPayment(m, { amountCents: 1990, customerName: 'Ana', actor: { type: 'api' } });
  const { pix } = await payments.serializePaymentWithQr(payment);
  assert.equal(pix.qr_code_url, `https://loja.teste/pay/${payment.id}/qr.png`);
  const isPng = (b: Buffer) => b.subarray(1, 4).toString() === 'PNG';
  assert.ok(isPng(Buffer.from(pix.qr_code_base64!.replace('data:image/png;base64,', ''), 'base64')));

  const image = (id: string) => qr.GET(new Request('https://loja.teste'), { params: Promise.resolve({ id }) });
  const res = await image(payment.id);
  assert.equal(res.headers.get('content-type'), 'image/png');
  assert.ok(isPng(Buffer.from(await res.arrayBuffer())));
  assert.equal((await image('pay_nao_existe')).status, 404);

  // Pago ou vencido: a imagem some, para ninguém pagar de novo.
  await payments.markPaid(payment.id, 'simulation');
  assert.equal((await image(payment.id)).status, 404);
  const paid = await payments.serializePaymentWithQr((await payments.getPaymentForMerchant(merchantId, payment.id))!);
  assert.deepEqual([paid.pix.qr_code_svg, paid.pix.qr_code_base64, paid.pix.qr_code_url], [null, null, null]);
});
