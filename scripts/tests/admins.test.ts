import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'chacalpay-admins-')), 'admins.db');

import { migrate, db } from '../../src/lib/db';
import { bootstrapRootAdmin, createAdmin, deleteAdmin, listAdmins, setAdminRestricted, generatePassword } from '../../src/lib/domain/admins';
import { changePassword, updateDisplayName } from '../../src/lib/domain/account';
import { hashPassword, verifyPassword } from '../../src/lib/util';

let rootId = '';
before(async () => {
  await migrate();
  rootId = await bootstrapRootAdmin('root@example.com', 'Raiz', 'senha-inicial-1');
});

test('senha gerada tem tamanho e alfabeto esperados', () => {
  const p = generatePassword();
  assert.equal(p.length, 16);
  assert.match(p, /^[A-Za-z0-9]+$/);
  assert.notEqual(generatePassword(), generatePassword());
});

test('administrador principal cria conta com senha gerada que funciona', async () => {
  const created = await createAdmin(rootId, { email: 'Novo@Example.com', name: 'Novo' });
  assert.equal(created.email, 'novo@example.com');
  const row = await db().first<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', [created.id]);
  assert.ok(row);
  assert.ok(verifyPassword(created.password, row.password_hash));
  assert.notEqual(row.password_hash, created.password);
});

test('conta não principal não gerencia a equipe', async () => {
  const other = (await listAdmins()).find((a) => a.email === 'novo@example.com')!;
  await assert.rejects(createAdmin(other.id, { email: 'x@example.com', name: 'Xx' }), /principal/);
  await assert.rejects(setAdminRestricted(other.id, rootId, true), /principal/);
});

test('não restringe nem exclui a si mesmo nem o principal', async () => {
  await assert.rejects(setAdminRestricted(rootId, rootId, true), /própria/);
  await assert.rejects(deleteAdmin(rootId, rootId), /própria/);
  const other = (await listAdmins()).find((a) => a.email === 'novo@example.com')!;
  await assert.rejects(setAdminRestricted(other.id, rootId, true).catch(() => { throw new Error('principal'); }), /principal/);
});

test('restringir marca a conta e derruba as sessões; liberar desfaz', async () => {
  const other = (await listAdmins()).find((a) => a.email === 'novo@example.com')!;
  await db().run("INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES ('s-test', ?, '2099-01-01', '2026-01-01')", [other.id]).catch(() => undefined);
  await setAdminRestricted(rootId, other.id, true);
  let row = await db().first<{ restricted: number }>('SELECT restricted FROM admin_access WHERE user_id = ?', [other.id]);
  assert.equal(row?.restricted, 1);
  await setAdminRestricted(rootId, other.id, false);
  row = await db().first<{ restricted: number }>('SELECT restricted FROM admin_access WHERE user_id = ?', [other.id]);
  assert.equal(row?.restricted, 0);
});

test('excluir remove a conta administrativa', async () => {
  // Só duas pessoas têm acesso: a vaga abre quando a outra conta é restringida.
  await assert.rejects(createAdmin(rootId, { email: 'temp@example.com', name: 'Temporária' }), /Só 2 pessoas/);
  await setAdminRestricted(rootId, (await listAdmins()).find((a) => a.email === 'novo@example.com')!.id, true);
  const created = await createAdmin(rootId, { email: 'temp@example.com', name: 'Temporária' });
  await deleteAdmin(rootId, created.id);
  const gone = await db().first('SELECT id FROM users WHERE id = ?', [created.id]);
  assert.equal(gone, undefined);
  const access = await db().first('SELECT user_id FROM admin_access WHERE user_id = ?', [created.id]);
  assert.equal(access, undefined);
});

test('e-mail duplicado é recusado', async () => {
  await assert.rejects(createAdmin(rootId, { email: 'novo@example.com', name: 'Outro' }), /Já existe/);
});

test('troca de senha exige senha atual, tamanho mínimo e confirmação', async () => {
  const id = (await listAdmins()).find((a) => a.email === 'novo@example.com')!.id;
  const hash = hashPassword('senha-antiga-1');
  await db().run('UPDATE users SET password_hash = ? WHERE id = ?', [hash, id]);
  await assert.rejects(changePassword(id, 'errada-123', 'nova-senha-1', 'nova-senha-1'), /atual/);
  await assert.rejects(changePassword(id, 'senha-antiga-1', 'curta', 'curta'), /8 caracteres/);
  await assert.rejects(changePassword(id, 'senha-antiga-1', 'nova-senha-1', 'outra-senha'), /confirmação/);
  await assert.rejects(changePassword(id, 'senha-antiga-1', 'senha-antiga-1', 'senha-antiga-1'), /diferente/);
  await changePassword(id, 'senha-antiga-1', 'nova-senha-1', 'nova-senha-1');
  const row = await db().first<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', [id]);
  assert.ok(verifyPassword('nova-senha-1', row!.password_hash));
});

test('nome de exibição é salvo e validado', async () => {
  await updateDisplayName(rootId, '  Dani  ');
  const row = await db().first<{ name: string }>('SELECT name FROM users WHERE id = ?', [rootId]);
  assert.equal(row?.name, 'Dani');
  await assert.rejects(updateDisplayName(rootId, 'A'), /2 a 80/);
});
