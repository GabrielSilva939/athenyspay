import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'athenys-visits-')), 'v.db');

import { migrate, db } from '../../src/lib/db';
import { bootstrapRootAdmin } from '../../src/lib/domain/admins';
import { recordEntry, type EntryContext } from '../../src/lib/domain/hub';
import { blockVisit, isBlocked, leaveVisit, listVisits, recordVisit, unblockVisit } from '../../src/lib/domain/hub-visits';
import { sha256 } from '../../src/lib/util';

const UA = 'Mozilla/5.0 (Linux; Android 10; K) Chrome/150 Mobile';
const ctx = (who: string | null, ip = '20.0.0.1'): EntryContext => ({ ip, userAgent: UA, place: 'Montes Claros, MG, BR', device: who && sha256(who) });
const pub = (who: string) => sha256(who).slice(0, 16);
const find = async (who: string) => (await listVisits(300)).find((v) => v.id === pub(who));
const old = (who: string, sec: number) => db().run('UPDATE admin_visits SET last_seen_at = ? WHERE id = ?', [new Date(Date.now() - sec * 1000).toISOString(), sha256(who)]);
let root = '';

before(async () => {
  await migrate();
  root = await bootstrapRootAdmin('dono@athenys.test', 'Dono', 'uma-senha-bem-longa');
});

test('a visita aparece ao vivo com aparelho e lugar, some ao sair e volta', async () => {
  assert.equal(await recordVisit(ctx('a'), { model: 'SM-S918B<script>', system: 'Android 15', screen: '412x915', lat: -16.7, lon: -43.8 }), true);
  let v = (await find('a'))!;
  assert.equal(v.live, true);
  assert.equal(v.device, 'SM-S918Bscript, Chrome no Android 15');
  assert.match(v.map!, /q=-16.7,-43.8/);
  await recordEntry('alguem@x.test', null, 'senha', ctx('a'));
  await recordEntry('alguem@x.test', null, 'senha', ctx('a'));
  await leaveVisit(ctx('a'));
  v = (await find('a'))!;
  assert.deepEqual([v.live, v.tried, v.misses], [false, 'alguem@x.test', 2]);
  await recordVisit(ctx('a'), {});
  v = (await find('a'))!;
  assert.deepEqual([v.live, v.count, v.device], [true, 1, 'SM-S918Bscript, Chrome no Android 15']);
  await old('a', 20);
  assert.equal((await find('a'))!.live, false, 'sem sinal por 14 segundos, saiu');
  await old('a', 3600);
  await recordVisit(ctx('a'), {});
  assert.equal((await find('a'))!.count, 2);
});

test('bloquear vale para o aparelho e a internet dele, e desbloquear desfaz', async () => {
  assert.deepEqual(await blockVisit(root, pub('a')), { ip: true });
  assert.equal(await isBlocked(ctx('a', '99.9.9.9')), true, 'mudou de internet');
  assert.equal(await isBlocked(ctx('outro')), true, 'janela anônima na mesma internet');
  assert.equal(await isBlocked(ctx(null)), true, 'sem cookie');
  assert.equal(await isBlocked(ctx('outro', '30.0.0.1')), false);
  assert.equal(await recordVisit(ctx('a'), {}), false);
  assert.equal((await find('a'))!.blocked, true);
  await unblockVisit(root, pub('a'));
  assert.equal(await isBlocked(ctx('a')), false);
  assert.equal(await isBlocked(ctx('outro')), false);
  await assert.rejects(blockVisit(root, "x' OR 1=1"), /não está mais/);
});

test('quem tem acesso nunca fica trancado fora', async () => {
  await recordVisit(ctx('intruso', '40.0.0.1'), {});
  await blockVisit(root, pub('intruso'));
  await recordEntry('dono@athenys.test', root, 'ok', ctx('dono', '40.0.0.1'));
  assert.equal(await isBlocked(ctx('dono', '40.0.0.1')), false, 'aparelho conhecido passa mesmo com a internet bloqueada');
  await recordVisit(ctx('dono', '40.0.0.1'), {});
  assert.equal((await find('dono'))!.known, 'Dono');
  await assert.rejects(blockVisit(root, pub('dono')), /tem acesso/);
  await recordVisit(ctx('vizinho', '40.0.0.2'), {});
  await recordEntry('dono@athenys.test', root, 'ok', ctx('dono', '40.0.0.2'));
  assert.deepEqual(await blockVisit(root, pub('vizinho')), { ip: false }, 'a internet do dono não é bloqueada');
  assert.equal(await isBlocked(ctx('vizinho', '40.0.0.2')), true);
  assert.equal(await isBlocked(ctx('celular novo do dono', '40.0.0.2')), false);
});

test('trocar de cookie sem parar não enche a lista', async () => {
  for (let i = 0; i < 14; i++) await recordVisit(ctx(`robo${i}`, '50.0.0.1'), {});
  assert.equal(Number((await db().first<{ n: number }>("SELECT COUNT(*) AS n FROM admin_visits WHERE ip = '50.0.0.1'"))?.n), 10);
});
