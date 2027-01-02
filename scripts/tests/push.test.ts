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
  assert.match(sent[0].payload.body, /^Pix gerado valor: R\$\s?100,00$/);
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

test('avisos de exemplo: 7, só ao dono, um por vez, sem criar venda nem saldo', async () => {
  const preview = require('../../src/lib/domain/push-preview');
  const t0 = Date.parse('2027-01-02T15:00:00.000Z');
  const rows = async (table: string) => Number((await db.db().first(`SELECT COUNT(*) AS n FROM ${table}`)).n);
  const before = [await rows('payments'), await rows('ledger_entries')];
  sent.length = 0;
  assert.equal(await preview.schedulePushPreview(merchantId, 'adm', t0), 7);
  await assert.rejects(preview.schedulePushPreview(merchantId, 'adm', t0), /já estão saindo/);
  const at = (await db.db().all('SELECT send_at FROM push_previews ORDER BY send_at')).map((r: any) => Date.parse(r.send_at));
  for (let i = 1; i < 7; i++) assert.ok(at[i] - at[i - 1] >= 60_000 && at[i] - at[i - 1] <= 120_000);
  await preview.sendDuePushPreview(t0);
  await preview.sendDuePushPreview(t0);
  assert.equal(sent.length, 1, 'o segundo espera a hora dele');
  for (const t of at.slice(1)) await preview.sendDuePushPreview(t);
  assert.equal(sent.length, 7);
  assert.ok(sent.every((s) => s.endpoint.endsWith('/dono')));
  assert.equal(new Set(sent.map((s) => s.payload.tag)).size, 7, 'um não apaga o outro no celular');
  assert.deepEqual([...new Set(sent.map((s) => s.payload.title))].sort(), ['Venda aprovada!', 'Venda pendente']);
  assert.ok(sent.every((s) => /R\$\s?(97|167),00$/.test(s.payload.body)));
  assert.deepEqual([await rows('payments'), await rows('ledger_entries')], before);
});

test('avisos de exemplo: conta sem aparelho explica, e aviso muito atrasado não sai', async () => {
  const preview = require('../../src/lib/domain/push-preview');
  const users = require('../../src/lib/domain/users');
  const other = await users.registerMerchant({ name: 'Sem celular', email: 'semcel@t.test', password: 'senha12345' });
  await assert.rejects(preview.schedulePushPreview(other.merchantId, 'adm'), /não tem aparelho/);
  const t0 = Date.parse('2027-01-03T15:00:00.000Z');
  await preview.schedulePushPreview(merchantId, 'adm', t0);
  sent.length = 0;
  await preview.sendDuePushPreview(t0 + 31 * 60_000);
  assert.equal(sent.length, 0);
});
