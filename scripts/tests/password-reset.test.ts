import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDb = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'athenys-reset-')), 'test.db');
process.env.DATABASE_PATH = tmpDb;
process.env.APP_URL = 'https://exemplo.test';

let mod: typeof import('../../src/lib/domain/password-reset');
let loginUser: typeof import('../../src/lib/domain/users').loginUser;
let registerMerchant: typeof import('../../src/lib/domain/users').registerMerchant;

before(async () => {
  const { migrate } = require('../../src/lib/db');
  await migrate();
  mod = require('../../src/lib/domain/password-reset');
  ({ loginUser, registerMerchant } = require('../../src/lib/domain/users'));
  await registerMerchant({ name: 'Loja Reset', email: 'dono@exemplo.test', password: 'senhaAntiga1' });
});

const capture = () => {
  const sent: { to: string; text: string }[] = [];
  const send = async (m: { to: string; text: string }) => { sent.push(m); return { ok: true as const }; };
  return { sent, send };
};
const tokenOf = (text: string) => decodeURIComponent(/redefinir-senha\?t=([^\s]+)/.exec(text)![1]);

test('e-mail sem conta não envia nada e não acusa erro', async () => {
  const c = capture();
  const r = await mod.requestPasswordReset('ninguem@exemplo.test', c.send as any);
  assert.equal(r.sent, false);
  assert.equal(c.sent.length, 0);
});

test('link troca a senha uma única vez', async () => {
  const c = capture();
  const r = await mod.requestPasswordReset('DONO@exemplo.test ', c.send as any);
  assert.equal(r.sent, true);
  assert.equal(c.sent[0].to, 'dono@exemplo.test');
  assert.match(c.sent[0].text, /https:\/\/exemplo\.test\/redefinir-senha\?t=/);
  const t = tokenOf(c.sent[0].text);
  assert.equal(await mod.checkResetToken(t), true);
  await assert.rejects(() => mod.resetPassword(t, 'curta', 'curta'), /8 caracteres/);
  await assert.rejects(() => mod.resetPassword(t, 'senhaNova123', 'outra12345'), /não coincide/);
  assert.equal(await mod.resetPassword(t, 'senhaNova123', 'senhaNova123'), 'merchant');
  await assert.rejects(() => loginUser('dono@exemplo.test', 'senhaAntiga1'), /incorretos/);
  assert.ok(await loginUser('dono@exemplo.test', 'senhaNova123'));
  assert.equal(await mod.checkResetToken(t), false);
  await assert.rejects(() => mod.resetPassword(t, 'outraSenha99', 'outraSenha99'), /venceu ou já foi usado/);
});

test('token inventado não vale', async () => {
  assert.equal(await mod.checkResetToken('abc'), false);
  await assert.rejects(() => mod.resetPassword('abc', 'senhaNova123', 'senhaNova123'), /venceu/);
});

test('limite de 3 pedidos por hora', async () => {
  const c = capture();
  for (let i = 0; i < 3; i++) await mod.requestPasswordReset('dono@exemplo.test', c.send as any);
  const r = await mod.requestPasswordReset('dono@exemplo.test', c.send as any);
  assert.equal(r.sent, false);
  assert.equal(r.reason, 'rate_limited');
});
