import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'chacalpay-push-')), 'push.db');
process.env.PIX_KEY = 'chacalpay@teste.com.br';
process.env.VAPID_PUBLIC_KEY = 'BPublicKeyTeste';
process.env.VAPID_PRIVATE_KEY = 'PrivateKeyTeste';
process.env.VAPID_SUBJECT = 'mailto:suporte@chacalpay.test';

let db: any;
let push: any;
let merchantId = '';
let ownerId = '';
const sent: { endpoint: string; payload: any }[] = [];

const sub = (n: string) => ({ endpoint: `https://push.example.test/${n}`, keys: { p256dh: `p-${n}`, auth: `a-${n}` } });

before(async () => {
  db = require('../../src/lib/db');
  push = require('../../src/lib/domain/push');
  const users = require('../../src/lib/domain/users');
  await db.migrate();
  const r = await users.registerMerchant({ name: 'Loja Push', email: 'push@chacalpay.test', password: 'senha12345' });
  merchantId = r.merchantId;
  ownerId = r.userId;
  const now = '2026-12-01T00:00:00.000Z';
  await db.db().run(
    "INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('usr_membro_push', 'membro-push@t.test', 'Membro', 'x', 'merchant', ?)",
    [now],
  );
  await db.db().run(
    "INSERT INTO merchant_members (merchant_id, user_id, role, created_at) VALUES (?, 'usr_membro_push', 'finance', ?)",
    [merchantId, now],
  );
  await db.db().run(
    "INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('usr_estranho_push', 'estranho-push@t.test', 'Outro', 'x', 'merchant', ?)",
    [now],
  );
  push.setPushSenderForTests(async (s: any, payload: any) => {
    sent.push({ endpoint: s.endpoint, payload });
  });
  await push.savePushSubscription(ownerId, sub('dono'), 'iPhone');
  await push.savePushSubscription('usr_membro_push', sub('membro'), 'iPad');
  await push.savePushSubscription('usr_estranho_push', sub('estranho'), 'Android');
});

test('venda pendente chega ao dono e à equipe, nunca a quem não é da loja', async () => {
  sent.length = 0;
  await push.notifyMerchantUsers(merchantId, push.pushMessages.paymentPending({ id: 'pay_1', amount_cents: 10000, customer_name: 'Ana' }));
  const endpoints = sent.map((s) => s.endpoint).sort();
  assert.deepEqual(endpoints, ['https://push.example.test/dono', 'https://push.example.test/membro']);
  assert.equal(sent[0].payload.title, 'Venda pendente');
  assert.match(sent[0].payload.body, /^Pix gerado no valor de R\$\s?100,00$/);
  assert.equal(sent[0].payload.url, '/dashboard/cobrancas');
});

test('notificações curtas no padrão das plataformas e destino correto', () => {
  const m = push.pushMessages;
  const cases = [
    [m.paymentPending({ id: 'p', amount_cents: 5000, customer_name: 'X' }), 'Venda pendente', '/dashboard/cobrancas'],
    [m.paymentApproved({ id: 'p', amount_cents: 5000, customer_name: 'X' }), 'Venda aprovada!', '/dashboard/cobrancas'],
    [m.withdrawalRequested('wd_1', 5000), 'Saque solicitado', '/dashboard/financeiro'],
    [m.withdrawalApproved('wd_1', 5000), 'Saque aprovado', '/dashboard/financeiro'],
    [m.withdrawalPaid('wd_1', 5000), 'Saque realizado', '/dashboard/financeiro'],
    [m.withdrawalRejected('wd_1', 5000), 'Saque recusado', '/dashboard/financeiro'],
  ];
  for (const [msg, label, url] of cases) {
    assert.equal(msg.title, label);
    assert.equal(msg.url, url);
    assert.equal(msg.sound, 'sale', `${label} toca o som de venda`);
    assert.match(msg.body, /R\$\s?50,00/);
    assert.ok(!msg.body.includes('X'), 'o nome do cliente não aparece na notificação');
  }
  const sale = m.paymentApproved({ id: 'p', amount_cents: 9700, fee_cents: 466, customer_name: 'X' });
  assert.match(sale.body, /^Valor: R\$\s?92,34$/);
  assert.equal(sale.sound, 'sale');
});

test('avisos de teste: três pendentes e três aprovadas, com valores e tags diferentes', async () => {
  sent.length = 0;
  for (let step = 0; step < 6; step++) await push.sendTestToUser(ownerId, step);
  const msgs = sent.map((s) => s.payload);
  assert.deepEqual(msgs.map((m: any) => m.title), Array(3).fill(['Venda pendente', 'Venda aprovada!']).flat());
  assert.equal(new Set(msgs.map((m: any) => m.body)).size, 6);
  assert.equal(new Set(msgs.map((m: any) => m.tag)).size, 6);
  assert.ok(msgs.every((m: any) => m.body.endsWith('(teste)')));
});

test('inscrição expirada (410) é removida e não quebra o envio', async () => {
  push.setPushSenderForTests(async (s: any) => {
    if (s.endpoint.endsWith('/membro')) throw Object.assign(new Error('gone'), { statusCode: 410 });
  });
  await push.notifyMerchantUsers(merchantId, push.pushMessages.withdrawalRequested('wd_2', 5000));
  assert.equal(await push.countUserSubscriptions('usr_membro_push'), 0);
  assert.equal(await push.countUserSubscriptions(ownerId), 1);
  push.setPushSenderForTests(async (s: any, payload: any) => {
    sent.push({ endpoint: s.endpoint, payload });
  });
});

test('sem chaves VAPID nada é enviado e nada lança erro', async () => {
  const saved = process.env.VAPID_PRIVATE_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
  sent.length = 0;
  await push.notifyMerchantUsers(merchantId, push.pushMessages.withdrawalApproved('wd_3', 5000));
  assert.equal(sent.length, 0);
  assert.equal(push.pushConfig().configured, false);
  process.env.VAPID_PRIVATE_KEY = saved;
});

test('inscrição inválida é recusada', async () => {
  await assert.rejects(push.savePushSubscription(ownerId, { endpoint: 'http://inseguro', keys: { p256dh: 'x', auth: 'y' } }, null), /inválida/);
  await assert.rejects(push.savePushSubscription(ownerId, { endpoint: 'https://ok.test/x', keys: { p256dh: '', auth: 'y' } } as any, null), /inválida/);
});
