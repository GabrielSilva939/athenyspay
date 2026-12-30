import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'athenys-door-')), 'door.db');

import { migrate, db } from '../../src/lib/db';
import { allowedAdminIds, bootstrapRootAdmin, deleteAdmin, setAdminRestricted } from '../../src/lib/domain/admins';
import { acceptInvite, allowDevice, createHubLink, deviceAllowed, listDevices, readHubLink, recordIntruder, revokeDevice, useDeviceLink } from '../../src/lib/domain/hub-door';
import * as hub from '../../src/lib/domain/hub';
import { registerMerchant } from '../../src/lib/domain/users';
import { hubHidden } from '../../src/lib/surface';
import { addAdmin } from '../admin-fixture';

const PASS = 'uma-senha-bem-longa';
const ctx = (device: string | null, ip = '10.0.0.1'): hub.EntryContext => ({ ip, userAgent: 'Chrome/1 Windows', place: 'Curitiba, PR, BR', device });
const tokenOf = (link: string) => new URL(link).searchParams.get('t')!;
const form = (email: string, over = {}) => ({ email, name: 'Pessoa Dois', password: PASS, confirm: PASS, ...over });
const intruders = async () => Number((await db().first<{ n: number }>(`SELECT COUNT(*) AS n FROM admin_entries WHERE result = 'escondido'`))?.n);
let rootId = '';

before(async () => {
  await migrate();
  rootId = await bootstrapRootAdmin('dono@athenys.test', 'Dono', PASS);
  await registerMerchant({ name: 'Loja', email: 'loja@um.test', password: 'senha12345' });
});

test('sem passe o painel não existe; só os links de uso único passam', () => {
  const pass = 'a'.repeat(43);
  for (const p of ['/login/hub', '/login/hub/entrar', '/login/hub/codigo', '/login/hub/sellers/x', '/login/hub/avisos', '/login/hub/convite', '/login/hub/aparelho']) {
    assert.equal(hubHidden(p, undefined, null), true, p);
    assert.equal(hubHidden(p, 'curto', 'curto'), true, p);
  }
  assert.equal(hubHidden('/login/nome-inventado', pass, pass), true, 'responde igual ao painel');
  assert.equal(hubHidden('/login/hub/entrar', undefined, pass), true, 'o link não abre as outras telas');
  assert.equal(hubHidden('/login/hub/convite', undefined, pass), false);
  assert.equal(hubHidden('/login/hub', pass, null), false);
  for (const p of ['/login', '/loginx', '/dashboard', '/api/webhooks/efi']) assert.equal(hubHidden(p, undefined, null), false, p);
});

test('quem já tinha entrado continua liberado, e aparelho retirado não volta na atualização seguinte', async () => {
  await db().run(`INSERT INTO admin_entries (id, email, user_id, result, ip, user_agent, place, device, new_device, created_at) VALUES ('e1', 'dono@athenys.test', ?, 'ok', '1', 'UA', NULL, 'antigo', 0, '2026-12-30T10:00:00.000Z'), ('e2', 'x', NULL, 'senha', '1', 'UA', NULL, 'invasor', 0, '2026-12-30T10:00:00.000Z')`, [rootId]);
  await migrate();
  assert.equal(await deviceAllowed('antigo'), true);
  assert.equal(await deviceAllowed('invasor'), false);
  assert.equal(await deviceAllowed(null), false);
  await revokeDevice(rootId, 'antigo');
  await migrate();
  assert.equal(await deviceAllowed('antigo'), false);
  await assert.rejects(revokeDevice(rootId, 'antigo'), /já foi retirado/);
  await db().run('DELETE FROM admin_entries');
});

test('convite: a pessoa cria a conta, ocupa a segunda vaga e só ela', async () => {
  const old = await addAdmin('velho@athenys.test', 'Velho');
  await allowDevice('dev-velho', ctx('dev-velho'), old);
  await assert.rejects(createHubLink(old, 'convite'), /principal/);
  const lost = tokenOf(await createHubLink(rootId, 'convite'));
  const token = tokenOf(await createHubLink(rootId, 'convite'));
  assert.equal(await readHubLink(lost, 'convite'), null, 'um link novo derruba o anterior');
  assert.equal(await readHubLink(token, 'aparelho'), null, 'convite não serve de liberação');

  await assert.rejects(acceptInvite(token, form('loja@um.test'), ctx('dev-2')), /já está em uso/);
  await assert.rejects(acceptInvite(token, form('dono@athenys.test'), ctx('dev-2')), /já está em uso/, 'o convite não toma a conta principal');
  await assert.rejects(acceptInvite(token, form('novo@athenys.test', { password: 'curta', confirm: 'curta' }), ctx('dev-2')), /12 caracteres/);
  await assert.rejects(acceptInvite(token, form('novo@athenys.test', { confirm: 'outra-senha-longa' }), ctx('dev-2')), /não são iguais/);
  await assert.rejects(acceptInvite(token, form('novo@athenys.test'), ctx(null)), /cookies/);
  assert.deepEqual(await allowedAdminIds(), [rootId, old], 'tentativa recusada não gasta o link nem mexe em ninguém');

  const both = await Promise.allSettled([acceptInvite(token, form('Novo@athenys.test'), ctx('dev-2')), acceptInvite(token, form('outro@athenys.test'), ctx('dev-3'))]);
  assert.equal(both.filter((r) => r.status === 'fulfilled').length, 1, 'dois envios juntos: um só vale');
  const ids = await allowedAdminIds();
  assert.equal(ids.length, 2);
  assert.ok(!ids.includes(old));
  assert.equal(await deviceAllowed('dev-velho'), false);
  assert.deepEqual((await Promise.all(['dev-2', 'dev-3'].map(deviceAllowed))).sort(), [false, true]);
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

test('convite para o mesmo e-mail troca a senha e derruba os aparelhos antigos', async () => {
  const id = (await allowedAdminIds())[1];
  const email = (await db().first<{ email: string }>('SELECT email FROM users WHERE id = ?', [id]))!.email;
  await acceptInvite(tokenOf(await createHubLink(rootId, 'convite')), form(email, { password: 'outra-senha-longa', confirm: 'outra-senha-longa' }), ctx('dev-9'));
  assert.deepEqual(await allowedAdminIds(), [rootId, id]);
  assert.equal(await deviceAllowed('dev-9'), true);
  await assert.rejects(hub.startHubLogin(email, PASS, ctx('dev-9')), /incorretos/);
  assert.equal((await hub.startHubLogin(email, 'outra-senha-longa', ctx('dev-9'))).userId, id);
  assert.equal((await Promise.all(['dev-2', 'dev-3'].map(deviceAllowed))).includes(true), false);
});

test('link de aparelho libera uma vez, vence, e cai com quem o criou', async () => {
  const second = (await allowedAdminIds())[1];
  const link = await createHubLink(second, 'aparelho');
  assert.match(link, /\/login\/hub\/aparelho\?t=[\w-]{43}$/);
  await useDeviceLink(tokenOf(link), ctx('celular'));
  assert.equal(await deviceAllowed('celular'), true);
  await assert.rejects(useDeviceLink(tokenOf(link), ctx('outro')), /venceu ou já foi usado/);
  const late = tokenOf(await createHubLink(second, 'aparelho'));
  await db().run(`UPDATE admin_links SET expires_at = '2020-01-01' WHERE used_at IS NULL`);
  await assert.rejects(useDeviceLink(late, ctx('outro')), /venceu/);
  const open = tokenOf(await createHubLink(second, 'aparelho'));
  await setAdminRestricted(rootId, second, true);
  assert.equal(await readHubLink(open, 'aparelho'), null);
  assert.equal(await deviceAllowed('celular'), false);
});

test('tirar uma pessoa não tranca fora quem usa o mesmo navegador', async () => {
  const third = await addAdmin('tres@athenys.test', 'Três');
  await hub.recordEntry('dono@athenys.test', rootId, 'ok', ctx('dividido'));
  await allowDevice('dividido', ctx('dividido'), third);
  await allowDevice('so-dele', ctx('so-dele'), third);
  await deleteAdmin(rootId, third);
  assert.equal(await deviceAllowed('dividido'), true);
  assert.equal(await deviceAllowed('so-dele'), false);
  assert.equal((await listDevices()).find((d) => d.id === 'dividido')?.email, 'dono@athenys.test');
});

test('passe falso é registrado uma vez por hora para cada endereço', async () => {
  await recordIntruder(ctx('falso', '66.6.6.6'));
  await recordIntruder(ctx('falso', '66.6.6.6'));
  await recordIntruder(ctx('falso', '77.7.7.7'));
  assert.equal(await intruders(), 2);
});
