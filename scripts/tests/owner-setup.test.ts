import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'athenys-dono-')), 'dono.db');

import { migrate } from '../../src/lib/db';
import { allowedAdminIds, bootstrapRootAdmin, isRootAdmin, listAdmins, setAdminRestricted } from '../../src/lib/domain/admins';
import { finishHubLogin, setupSecret, startHubLogin } from '../../src/lib/domain/hub';
import { activateOwner, OWNER_SETUP, ownerSetupOpen } from '../../src/lib/domain/owner-setup';
import { registerMerchant } from '../../src/lib/domain/users';
import { totpCode } from '../../src/lib/totp';
import { randomToken, sha256 } from '../../src/lib/util';

const token = randomToken();
const setup = { hash: sha256(token), until: new Date(Date.now() + 60_000).toISOString() };
const PASS = 'uma-senha-bem-longa';
const input = { email: ' Dono@Athenys.test', name: 'Dono', password: PASS, confirm: PASS };
const ctx = { ip: '10.0.0.1', userAgent: 'Chrome', place: null, device: 'd1' };
let old = '';

before(async () => {
  await migrate();
  old = await bootstrapRootAdmin('antigo@athenys.test', 'Antigo', 'senha-antiga-1');
  await registerMerchant({ name: 'Loja', email: 'loja@um.test', password: 'senha12345' });
});

test('link errado, vencido ou de loja não cria acesso', async () => {
  assert.equal(await ownerSetupOpen('', setup), false);
  assert.equal(await ownerSetupOpen(randomToken(), setup), false);
  assert.equal(await ownerSetupOpen(token, { ...setup, until: '2020-01-01T00:00:00.000Z' }), false);
  await assert.rejects(activateOwner(randomToken(), input, setup), /venceu ou já foi usado/);
  await assert.rejects(activateOwner(token, { ...input, email: 'loja@um.test' }, setup), /já é de uma loja/);
  await assert.rejects(activateOwner(token, { ...input, password: 'curta', confirm: 'curta' }, setup), /12 caracteres/);
  await assert.rejects(activateOwner(token, { ...input, confirm: 'outra-senha-longa' }, setup), /não são iguais/);
  assert.equal(await ownerSetupOpen(token, setup), true, 'um erro de digitação não gasta o link');
  assert.equal((await listAdmins()).length, 1);
});

test('o link vale uma vez, cria a principal e restringe a equipe antiga', async () => {
  const both = await Promise.allSettled([activateOwner(token, input, setup), activateOwner(token, { ...input, email: 'x@athenys.test' }, setup)]);
  assert.equal(both.filter((r) => r.status === 'fulfilled').length, 1);
  const id = (both.find((r) => r.status === 'fulfilled') as PromiseFulfilledResult<string>).value;
  assert.equal(await ownerSetupOpen(token, setup), false);
  assert.deepEqual(await allowedAdminIds(), [id]);
  assert.equal(await isRootAdmin(old), false);
  await assert.rejects(startHubLogin('antigo@athenys.test', 'senha-antiga-1', ctx), /incorretos/);
  const email = (await listAdmins()).find((a) => a.id === id)!.email;
  const { token: step } = await startHubLogin(email, PASS, ctx);
  assert.equal((await finishHubLogin(step, totpCode(await setupSecret(id)), ctx)).userId, id);
  await setAdminRestricted(id, old, false);
  assert.deepEqual((await allowedAdminIds()).sort(), [id, old].sort());
});

test('o link publicado guarda só o hash e tem prazo curto', () => {
  assert.match(OWNER_SETUP.hash, /^[a-f0-9]{64}$/);
  assert.ok(Date.parse(OWNER_SETUP.until) < Date.parse('2027-01-02'));
});
