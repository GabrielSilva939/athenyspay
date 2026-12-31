import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'athenys-board-')), 'board.db');

import { migrate, db } from '../../src/lib/db';
import { beltSellers, getBoardSeries, getTopProducts, getTopSellers, salesByHour, waitingMessages } from '../../src/lib/domain/hub-board';
import { registerMerchant } from '../../src/lib/domain/users';

// 15 de janeiro de 2027, 12h30 em Brasília.
const NOW = Date.parse('2027-01-15T15:30:00.000Z');
const HOUR = 3600_000;
const ids: string[] = [];
let n = 0;

const insert = async (table: string, row: Record<string, unknown>) => {
  const cols = (await db().all<{ name: string; notnull: number; dflt_value: string | null; pk: number; type: string }>(`PRAGMA table_info(${table})`));
  const full: Record<string, unknown> = { ...row };
  for (const c of cols) if (!(c.name in full) && (c.notnull || c.pk) && c.dflt_value === null) full[c.name] = /INT/i.test(c.type) ? 0 : `${c.name}-${++n}`;
  const keys = Object.keys(full);
  await db().run(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, Object.values(full));
};
const pay = async (merchant: string, cents: number, at: number, paid: boolean, link: string | null = null) => {
  const iso = new Date(at).toISOString();
  const id = `pay_${++n}`;
  await insert('payments', { id, merchant_id: merchant, amount_cents: cents, fee_cents: cents / 10, status: paid ? 'paid' : 'pending', created_at: iso, paid_at: paid ? iso : null, payment_link_id: link });
  if (paid) await insert('ledger_entries', { id: `led_${n}`, merchant_id: merchant, type: 'fee', amount_cents: -cents / 10, created_at: iso });
};

before(async () => {
  await migrate();
  for (const x of ['um', 'dois']) ids.push((await registerMerchant({ name: `Loja ${x}`, email: `loja@${x}.test`, password: 'senha12345' })).merchantId);
  await db().run('PRAGMA foreign_keys = OFF');
  const at = new Date(NOW).toISOString();
  await insert('products', { id: 'prd_1', merchant_id: ids[0], name: 'Curso', kind: 'digital', price_cents: 5_000, link_id: 'lnk_1', created_at: at, updated_at: at });
  await insert('product_offers', { product_id: 'prd_1', link_id: 'lnk_2', created_at: at });
  await pay(ids[0], 10_000, NOW - 2 * HOUR, true, 'lnk_1');
  await pay(ids[0], 5_000, NOW - 3 * HOUR, true, 'lnk_2');
  await pay(ids[0], 5_000, NOW - 3 * HOUR, false, 'lnk_1');
  await pay(ids[1], 4_000, NOW - 2 * HOUR, true);
  await pay(ids[1], 8_000, NOW - 26 * HOUR, true);
  // Ontem, depois da hora de agora: não entra na comparação de hoje.
  await pay(ids[1], 90_000, NOW - 20 * HOUR, true);
});

test('hoje compara com ontem só até a mesma hora e deixa vazio o que não chegou', async () => {
  const s = await getBoardSeries('hoje', NOW);
  assert.deepEqual(s.now, { sales: 19_000, salesCount: 3, gain: 1_900, created: 24_000, createdCount: 4 });
  assert.equal(s.before?.sales, 8_000);
  assert.equal(s.points.length, 24);
  assert.equal(s.points[10].sales, 14_000);
  assert.equal(s.points[10].prev.sales, 8_000);
  assert.equal(s.points[12].sales, 0);
  assert.equal(s.points[13].sales, null);
  assert.equal(s.points[13].prev.sales, null);
});

test('sete dias tem um ponto por dia e tudo tem um por mês, sem comparação', async () => {
  const week = await getBoardSeries('7', NOW);
  assert.equal(week.points.length, 7);
  assert.equal(week.now.sales, 117_000);
  assert.equal(week.points.at(-1)?.title, 'Hoje, 15/01');
  assert.equal(week.points.reduce((a, p) => a + (p.gain ?? 0), 0), week.now.gain);
  const all = await getBoardSeries('tudo', NOW);
  assert.equal(all.before, null);
  assert.deepEqual(all.points.map((p) => p.label), ['01/2027']);
});

test('sellers e produtos mostram quanto rendeu para a Athenys, com ofertas somadas', async () => {
  const [first, second] = await getTopSellers('hoje', 6, NOW);
  assert.equal(first.name, 'Loja um');
  assert.deepEqual([first.sold, first.count, first.created, first.gain, first.before, first.product], [15_000, 2, 3, 1_500, 0, 'Curso']);
  assert.equal(first.trend.reduce((a, b) => a + b, 0), 15_000);
  assert.deepEqual([second.sold, second.before, second.product], [4_000, 8_000, null]);
  const products = await getTopProducts('hoje', 5, NOW);
  assert.equal(products.length, 1);
  assert.deepEqual([products[0].sold, products[0].count, products[0].created, products[0].gain, products[0].seller], [15_000, 2, 3, 1_500, 'Loja um']);
});

test('horários seguem Brasília', async () => {
  const hours = await salesByHour('hoje', NOW);
  assert.deepEqual([hours[9].count, hours[10].count, hours[13].count], [1, 2, 0]);
});

test('mensagens trazem a última fala do seller e só as abertas', async () => {
  const at = (h: number) => new Date(NOW - h * HOUR).toISOString();
  await insert('support_tickets', { id: 't1', merchant_id: ids[0], topic: 'saque', status: 'open', created_at: at(3), updated_at: at(1) });
  await insert('support_tickets', { id: 't2', merchant_id: ids[1], topic: 'saque', status: 'closed', created_at: at(3), updated_at: at(1) });
  await insert('support_messages', { id: 'm1', ticket_id: 't1', author: 'merchant', body: 'primeira', created_at: at(3) });
  await insert('support_messages', { id: 'm2', ticket_id: 't1', author: 'merchant', body: 'última', created_at: at(1) });
  const list = await waitingMessages();
  assert.deepEqual(list.map((m) => [m.seller, m.body]), [['Loja um', 'última']]);
});

test('esteira mostra saque antes de mensagem, mensagem antes de venda e quem ainda não vendeu', async () => {
  const novo = (await registerMerchant({ name: 'Loja três', email: 'loja@tres.test', password: 'senha12345' })).merchantId;
  const at = new Date(NOW).toISOString();
  let list = await beltSellers();
  assert.deepEqual(list.map((s) => [s.name, s.sold, s.last?.kind ?? null]), [['Loja dois', 102_000, 'sale'], ['Loja um', 15_000, 'message'], ['Loja três', 0, null]]);
  assert.equal(list[0].last?.cents, 4_000);
  await insert('withdrawals', { id: 'w1', merchant_id: ids[0], amount_cents: 3_000, status: 'requested', created_at: at, updated_at: at });
  await db().run("UPDATE merchants SET status = 'suspended' WHERE id = ?", [novo]);
  list = await beltSellers();
  assert.equal(list.length, 2);
  assert.deepEqual([list[1].last?.kind, list[1].last?.cents], ['withdrawal', 3_000]);
});
