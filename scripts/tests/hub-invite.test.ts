import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'athenys-door-')), 'door.db');

import { migrate, db } from '../../src/lib/db';
import { allowedAdminIds, bootstrapRootAdmin, deleteAdmin } from '../../src/lib/domain/admins';
import { acceptInvite, createInvite, readInvite } from '../../src/lib/domain/hub-invite';
import * as hub from '../../src/lib/domain/hub';
import { checkResetToken, requestPasswordReset, resetPassword } from '../../src/lib/domain/password-reset';
import { hashPassword, sha256 } from '../../src/lib/util';
import { registerMerchant } from '../../src/lib/domain/users';
import { addAdmin } from '../admin-fixture';

const PASS = 'uma-senha-bem-longa';
const ctx = (device: string | null, ip = '10.0.0.1'): hub.EntryContext => ({ ip, userAgent: 'Chrome/1 Windows', place: 'Curitiba, PR, BR', device });
const tokenOf = (link: string) => new URL(link).searchParams.get('t')!;
const form = (email: string, over = {}) => ({ email, name: 'Pessoa Dois', password: PASS, confirm: PASS, ...over });
let rootId = '';

before(async () => {
  await migrate();
  rootId = await bootstrapRootAdmin('dono@athenys.test', 'Dono', PASS);
  await registerMerchant({ name: 'Loja', email: 'loja@um.test', password: 'senha12345' });
});

test('convite: a pessoa cria a conta, ocupa a segunda vaga e só ela', async () => {
  const old = await addAdmin('velho@athenys.test', 'Velho');
  await assert.rejects(createInvite(old), /principal/);
  const lost = tokenOf(await createInvite(rootId));
  const token = tokenOf(await createInvite(rootId));
  assert.equal(await readInvite(lost), null, 'um link novo derruba o anterior');

  await assert.rejects(acceptInvite(token, form('loja@um.test'), ctx('dev-2')), /já está em uso/);
  await assert.rejects(acceptInvite(token, form('dono@athenys.test'), ctx('dev-2')), /já está em uso/, 'o convite não toma a conta principal');
  await assert.rejects(acceptInvite(token, form('novo@athenys.test', { password: 'curta', confirm: 'curta' }), ctx('dev-2')), /12 caracteres/);
  await assert.rejects(acceptInvite(token, form('novo@athenys.test', { confirm: 'outra-senha-longa' }), ctx('dev-2')), /não são iguais/);
  assert.deepEqual(await allowedAdminIds(), [rootId, old], 'tentativa recusada não gasta o link nem mexe em ninguém');

  const both = await Promise.allSettled([acceptInvite(token, form('Novo@athenys.test'), ctx('dev-2')), acceptInvite(token, form('outro@athenys.test'), ctx('dev-3'))]);
  assert.equal(both.filter((r) => r.status === 'fulfilled').length, 1, 'dois envios juntos: um só vale');
  const ids = await allowedAdminIds();
  assert.equal(ids.length, 2);
  assert.ok(!ids.includes(old));
  await assert.rejects(acceptInvite(token, form('mais@athenys.test'), ctx('dev-4')), /venceu ou já foi usado/);

  const email = (await db().first<{ email: string }>('SELECT email FROM users WHERE id = ?', [ids[1]]))!.email;
  // A segunda pessoa entra só com a senha; a sessão vale e as confirmações pedem a senha.
  const entered = await hub.startHubLogin(email, PASS, ctx('dev-2'));
  assert.deepEqual(entered, { token: null, userId: ids[1] });
  const open = async (id: string, userId: string) => {
    await db().run(`INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z')`, [id, userId, new Date().toISOString()]);
    await hub.registerHubSession(id, userId, ctx('dev-2'));
    return hub.readHubSession(id, ctx('dev-2').userAgent);
  };
  assert.equal((await open('s-socio', ids[1]))?.id, ids[1]);
  await assert.rejects(hub.startHubLogin(email, 'errada', ctx('dev-2')), /incorretos/);
  await assert.rejects(hub.confirmWithCode(ids[1], 'errada'), /Senha incorreta/);
  await hub.confirmWithCode(ids[1], PASS);

  // A conta principal nunca entra sem o código, nem com a marca no banco.
  await db().run(`INSERT INTO admin_password_only (user_id, created_by, created_at) VALUES (?, ?, '2026')`, [rootId, rootId]);
  assert.equal(await hub.isPasswordOnly(rootId), false);
  assert.ok((await hub.startHubLogin('dono@athenys.test', PASS, ctx('dev-1'))).token);
  assert.equal(await open('s-dono', rootId), null);
  await assert.rejects(hub.confirmWithCode(rootId, PASS), /Código incorreto/);
  await db().run('DELETE FROM admin_password_only WHERE user_id = ?', [rootId]);
});

test('convite para o mesmo e-mail troca a senha e a anterior deixa de valer', async () => {
  const id = (await allowedAdminIds())[1];
  const email = (await db().first<{ email: string }>('SELECT email FROM users WHERE id = ?', [id]))!.email;
  await acceptInvite(tokenOf(await createInvite(rootId)), form(email, { password: 'outra-senha-longa', confirm: 'outra-senha-longa' }), ctx('dev-9'));
  assert.deepEqual(await allowedAdminIds(), [rootId, id]);
  await assert.rejects(hub.startHubLogin(email, PASS, ctx('dev-9')), /incorretos/);
  assert.equal((await hub.startHubLogin(email, 'outra-senha-longa', ctx('dev-9'))).userId, id);
});

test('a segunda conta entra sem o código mesmo se foi criada antes do convite; a principal nunca', async () => {
  const second = (await allowedAdminIds())[1];
  await db().run('DELETE FROM admin_password_only');
  assert.equal(await hub.isPasswordOnly(second), false);
  await migrate();
  assert.equal(await hub.isPasswordOnly(second), true);
  assert.equal(Number((await db().first<{ n: number }>('SELECT COUNT(*) AS n FROM admin_password_only WHERE user_id = ?', [rootId]))?.n), 0);
});

test('só duas pessoas: uma terceira conta com a senha certa não entra, nem recupera a senha pelo site', async () => {
  const third = await addAdmin('tres@athenys.test', 'Três');
  await db().run('UPDATE users SET password_hash = ? WHERE id = ?', [hashPassword(PASS), third]);
  assert.equal((await allowedAdminIds()).length, 2);
  await assert.rejects(hub.startHubLogin('tres@athenys.test', PASS, ctx('qualquer', '9.9.9.9')), /incorretos/);

  let mails = 0;
  const send = async () => { mails++; return { ok: true } as never; };
  for (const email of ['dono@athenys.test', 'tres@athenys.test']) assert.deepEqual(await requestPasswordReset(email, send), { sent: false, reason: 'no_account' });
  assert.equal(mails, 0);
  await db().run(`INSERT INTO password_resets (id, user_id, created_at, expires_at) VALUES (?, ?, '2026', '2099-01-01')`, [sha256('antigo'), rootId]);
  assert.equal(await checkResetToken('antigo'), false, 'nem um link antigo serve');
  await assert.rejects(resetPassword('antigo', 'senha-trocada-1', 'senha-trocada-1'), /venceu/);
  await deleteAdmin(rootId, third);
});
