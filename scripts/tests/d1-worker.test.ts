import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import Database from 'better-sqlite3';
import { checkSameDatabase, createWorkerD1, type Db } from '../../src/lib/db';

/** O Worker de verdade (cloudflare/banco/worker.js) com um D1 de mentira por baixo. */
const KEY = 'chave-de-teste-com-mais-de-32-letras';
const URL_ = 'https://banco.test/';
const real = globalThis.fetch;
const conn = new Database(':memory:');
let worker: { fetch(req: Request, env: unknown): Promise<Response> };
let calls = 0;
let broken: Array<'rede' | 'depois'> = [];

const stmt = (sql: string, params: unknown[] = []) => ({
  bind: (...p: unknown[]) => stmt(sql, p),
  async all() {
    try {
      const s = conn.prepare(sql);
      if (s.reader) return { results: s.all(...params), meta: { changes: 0 } };
      return { results: [], meta: { changes: s.run(...params).changes } };
    } catch (err) {
      throw new Error(`D1_ERROR: ${(err as Error).message}: ${(err as { code?: string }).code}`);
    }
  },
});
const env = { DB_KEY: KEY, DB: { prepare: (sql: string) => stmt(sql), batch: (all: Array<ReturnType<typeof stmt>>) => Promise.all(all.map((s) => s.all())) } };
const ask = (init: RequestInit, e: unknown = env) => worker.fetch(new Request(URL_, init), e);
const post = (body: unknown, key = KEY) => ({ method: 'POST', headers: { authorization: `Bearer ${key}` }, body: JSON.stringify(body) });

let d1: Db;
before(async () => {
  worker = (await import(path.join(process.cwd(), 'cloudflare/banco/worker.js'))).default;
  worker = (worker as any).default ?? worker;
  conn.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, nome TEXT UNIQUE)');
  globalThis.fetch = (async (input: string, init: RequestInit) => {
    calls++;
    const how = broken.shift();
    if (how === 'rede') throw new TypeError('fetch failed');
    const res = await ask({ method: init.method, headers: init.headers, body: init.body });
    if (how === 'depois') throw new TypeError('caiu depois de gravar');
    return res;
  }) as typeof fetch;
  d1 = createWorkerD1(URL_, KEY);
});
beforeEach(() => { calls = 0; broken = []; conn.exec('DELETE FROM t'); });
after(() => { globalThis.fetch = real; });

test('grava, lê e junta leituras em uma ida', async () => {
  assert.equal((await d1.run('INSERT INTO t (id, nome) VALUES (?, ?), (?, ?)', [1, 'a', 2, undefined])).changes, 2);
  calls = 0;
  const [one, all, none] = await Promise.all([d1.first('SELECT nome FROM t WHERE id = ?', [1]), d1.all('SELECT id, nome FROM t ORDER BY id'), d1.first('SELECT 1 FROM t WHERE id = 9')]);
  assert.equal(calls, 1);
  assert.equal(one.nome, 'a');
  assert.deepEqual(all.map((r) => r.nome), ['a', null]);
  assert.equal(none, undefined);
});

test('sem a chave certa a resposta é um 404 vazio, igual para todo mundo', async () => {
  const body = { sql: 'SELECT 1' };
  for (const init of [{ method: 'GET' }, { method: 'POST', body: '{}' }, post(body, 'errada'), post(body, KEY + 'x'), post(body, KEY.slice(0, -1)), post(body, '')]) {
    const res = await ask(init);
    assert.equal(res.status, 404);
    assert.equal(await res.text(), '');
  }
  // Worker sem chave, ou com chave curta, não abre para ninguém.
  assert.equal((await ask(post(body, ''), { DB: env.DB })).status, 404);
  assert.equal((await ask(post(body, 'curta'), { ...env, DB_KEY: 'curta' })).status, 404);
  assert.equal((await ask(post(body))).status, 200);
});

test('pedido malformado ou grande demais é recusado', async () => {
  for (const body of [null, {}, { sql: '' }, { sql: 'SELECT 1', params: 'x' }, { batch: [] }, { batch: Array(51).fill({ sql: 'SELECT 1' }) }]) assert.equal((await ask(post(body))).status, 400);
});

test('erro da consulta é 400, e banco fora do ar é 503', async () => {
  assert.equal((await ask(post({ sql: 'SELECT * FROM nada' }))).status, 400);
  conn.exec(`INSERT INTO t VALUES (1, 'a')`);
  await assert.rejects(d1.run(`INSERT INTO t VALUES (2, 'a')`), /UNIQUE constraint failed/);
  const down = { prepare: () => ({ bind: () => ({ all: async () => { throw new Error('D1_ERROR: Network connection lost.'); } }) }) };
  assert.equal((await ask(post({ sql: 'SELECT 1' }), { ...env, DB: down })).status, 503);
});

test('falha de rede repete a leitura uma vez, e nunca a gravação', async () => {
  broken = ['rede'];
  assert.equal((await d1.first('SELECT 7 AS n')).n, 7);
  assert.equal(calls, 2);

  calls = 0; broken = ['depois'];
  await assert.rejects(d1.run('INSERT INTO t (nome) VALUES (?)', ['uma vez']));
  assert.equal(calls, 1);
  assert.equal((await d1.first('SELECT COUNT(*) AS n FROM t')).n, 1);

  calls = 0; broken = ['depois'];
  await assert.rejects(d1.first('UPDATE t SET nome = ? RETURNING id', ['x']));
  assert.equal(calls, 1);

  calls = 0; broken = ['rede', 'rede', 'rede'];
  await assert.rejects(d1.first('SELECT 1'));
  assert.equal(calls, 2);
});

test('endereço sem https e chave curta não sobem', () => {
  assert.throws(() => createWorkerD1('http://banco.test', KEY), /https/);
  assert.throws(() => createWorkerD1(URL_, 'curta'), /32/);
});

test('ao publicar, só passa se os dois caminhos chegam ao mesmo banco', async () => {
  const fake = (rows: unknown[]) => ({ all: async () => rows }) as unknown as Db;
  assert.ok((await checkSameDatabase(fake([{ id: 'a' }]), fake([{ id: 'a' }]))) >= 0);
  await assert.rejects(checkSameDatabase(fake([]), fake([{ id: 'a' }])), /mesmo banco/);
  await assert.rejects(checkSameDatabase(fake([{ id: 'b' }]), fake([{ id: 'a' }])), /mesmo banco/);
  await assert.rejects(checkSameDatabase(fake([]), fake([])), /mesmo banco/);
});
