import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { canShare, createD1 } from '../../src/lib/db';

const real = globalThis.fetch;
let sent: any[] = [];
let answer: (body: any) => { status?: number; json: any };
const row = (q: { sql: string; params?: unknown[] }) => ({ results: [{ sql: q.sql, p: q.params?.[0] ?? null }], meta: { changes: 1 } });
beforeEach(() => {
  sent = [];
  answer = (body) => ({ json: { success: true, result: body.batch ? body.batch.map(row) : [row(body)] } });
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    sent.push(body);
    const a = answer(body);
    return new Response(JSON.stringify(a.json), { status: a.status ?? 200 });
  }) as typeof fetch;
});
after(() => { globalThis.fetch = real; });
const d1 = createD1('conta', 'banco', 'token');

test('leituras do mesmo instante vão em um pedido e cada uma recebe a sua resposta', async () => {
  const got = await Promise.all([d1.first('SELECT 1', ['a']), d1.all('SELECT 2', ['b']), d1.first('WITH x AS (SELECT 3) SELECT * FROM x', ['c'])]);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].batch.length, 3);
  assert.deepEqual([got[0].p, got[1][0].p, got[2].p], ['a', 'b', 'c']);
});

test('gravação e arquivo vão sozinhos, e uma leitura só usa o formato simples', async () => {
  await Promise.all([d1.run('INSERT INTO t VALUES (?)', [1]), d1.first('SELECT data FROM kyc_chunks'), d1.first('SELECT 1')]);
  assert.equal(sent.length, 3);
  assert.ok(sent.every((b) => !b.batch));
  assert.equal(canShare('WITH a AS (SELECT 1) UPDATE t SET x = 1'), false);
  assert.equal(canShare('UPDATE t SET x = 1 RETURNING id'), false);
});

test('mais de 20 leituras se dividem em pedidos', async () => {
  const got = await Promise.all(Array.from({ length: 45 }, (_, i) => d1.first('SELECT 1', [i])));
  assert.deepEqual(sent.map((b) => b.batch.length), [20, 20, 5]);
  assert.deepEqual(got.map((r) => r.p), Array.from({ length: 45 }, (_, i) => i));
});

test('consulta com erro não derruba as vizinhas', async () => {
  const bad = { status: 400, json: { success: false, errors: [{ message: 'no such table' }] } };
  const good = answer;
  answer = (b) => (b.batch || b.sql === 'SELECT ruim' ? bad : good(b));
  const got = await Promise.allSettled([d1.first('SELECT boa', ['x']), d1.first('SELECT ruim')]);
  assert.equal(got[0].status, 'fulfilled');
  assert.equal(got[1].status, 'rejected');
});

test('limite de pedidos da Cloudflare não é repetido', async () => {
  answer = () => ({ status: 429, json: { success: false } });
  const got = await Promise.allSettled([d1.first('SELECT 1'), d1.first('SELECT 2')]);
  assert.ok(got.every((r) => r.status === 'rejected' && /429/.test(String(r.reason))));
  assert.equal(sent.length, 1);
});
