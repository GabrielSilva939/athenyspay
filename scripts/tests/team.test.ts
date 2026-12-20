import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'chacalpay-team-')), 'team.db');
process.env.PIX_KEY = 'chacalpay@teste.com.br';

let db: any;
let users: any;
let team: any;
let perms: any;
let ownerId = '';
let ownerMerchantId = '';
let memberId = '';
let secondMerchantId = '';

before(async () => {
  db = require('../../src/lib/db');
  users = require('../../src/lib/domain/users');
  team = require('../../src/lib/domain/team');
  perms = require('../../src/lib/permissions');
  await db.migrate();
  const owner = await users.registerMerchant({ name: 'Loja Dona', email: 'dona@team.test', password: 'senha-forte-1' });
  ownerId = owner.userId;
  ownerMerchantId = owner.merchantId;
  const member = await users.registerMerchant({ name: 'Loja Membro', email: 'membro@team.test', password: 'senha-forte-2' });
  memberId = member.userId;
  secondMerchantId = member.merchantId;
});

test('dono tem todas as permissões; perfis restritos são limitados', () => {
  for (const p of perms.PERMISSIONS) assert.equal(perms.hasPermission('owner', p), true, p);
  assert.equal(perms.hasPermission('support', 'payments.refund'), false);
  assert.equal(perms.hasPermission('finance', 'payments.refund'), true);
  assert.equal(perms.hasPermission('finance', 'api_keys.manage'), false);
  assert.equal(perms.hasPermission('developer', 'webhooks.manage'), true);
  assert.equal(perms.hasPermission('admin', 'team.manage'), false);
  assert.equal(perms.hasPermission('admin', 'settings.manage'), true);
});

test('convite exige conta existente e não duplica membro', async () => {
  await assert.rejects(team.addMember(ownerMerchantId, 'ninguem@team.test', 'support', ownerId), /criar uma conta/);
  await team.addMember(ownerMerchantId, 'MEMBRO@team.test', 'finance', ownerId);
  await assert.rejects(team.addMember(ownerMerchantId, 'membro@team.test', 'support', ownerId), /já faz parte/);
  await assert.rejects(team.addMember(ownerMerchantId, 'dona@team.test', 'support', ownerId), /já é o dono/);
  await assert.rejects(team.addMember(ownerMerchantId, 'membro@team.test', 'owner', ownerId), /válido/);
});

test('membro passa a ver a loja convidada em listMerchantAccess, com papel', async () => {
  const access = await team.listMerchantAccess(memberId);
  const ids = access.map((a: any) => [a.merchant.id, a.role]);
  assert.deepEqual(ids[0], [secondMerchantId, 'owner']);
  assert.deepEqual(ids[1], [ownerMerchantId, 'finance']);
});

test('lista da equipe inclui dono e membro', async () => {
  const list = await team.listTeam(ownerMerchantId);
  assert.equal(list[0].role, 'owner');
  assert.equal(list[1].role, 'finance');
  assert.equal(list[1].email, 'membro@team.test');
});

test('alterar papel e remover membro', async () => {
  await team.changeMemberRole(ownerMerchantId, memberId, 'developer', ownerId);
  assert.equal((await team.listTeam(ownerMerchantId))[1].role, 'developer');
  await assert.rejects(team.changeMemberRole(ownerMerchantId, 'inexistente', 'admin', ownerId), /não encontrado/);
  await team.removeMember(ownerMerchantId, memberId, ownerId);
  const access = await team.listMerchantAccess(memberId);
  assert.equal(access.length, 1);
  assert.equal(access[0].merchant.id, secondMerchantId);
});

test('auditoria registra convite, troca de papel e remoção', async () => {
  const rows = await db.db().all("SELECT action FROM audit_logs WHERE merchant_id = ? AND action LIKE 'team.%' ORDER BY rowid", [ownerMerchantId]) as { action: string }[];
  assert.deepEqual(rows.map((r) => r.action), ['team.member_added', 'team.member_role_changed', 'team.member_removed']);
});
