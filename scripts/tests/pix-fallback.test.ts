import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'athenys-reserva-')), 'reserva.db');
process.env.PIX_KEY = 'chacalpay@teste.com.br';
process.env.PIX_ALLOW_WITHOUT_SPLIT = 'true';
delete process.env.PIX_PROVIDER;

let d: any;
let m: any;
const CPF = '52998224725';
const calls: string[] = [];
/** O que cada parceiro falso faz com a próxima cobrança. */
const mode: Record<string, 'ok' | 'fail' | 'slow' | 'customer'> = {};

const partner = (name: string, needsPayer = false) => ({
  name,
  needsPayer,
  capabilities: { subaccount: false, split: false, payout: false },
  createSubaccount: async () => ({ ref: 'x' }),
  createCharge: async (i: any) => {
    calls.push(name);
    const { AppError } = require('../../src/lib/util');
    if (mode[name] === 'fail') throw new AppError('Não foi possível gerar o Pix agora.', 502, 'provider_error');
    if (mode[name] === 'customer') throw new AppError('CPF ou CNPJ inválido.', 400, 'invalid_customer');
    if (mode[name] === 'slow') await new Promise((r) => setTimeout(r, 250));
    return { providerChargeId: `${name}:${i.txid}`, copyPaste: `PIX-${name}` };
  },
  getCharge: async () => ({ state: 'pending', amountCents: 4990 }),
  payout: async () => ({ ref: 'x' }),
});

const sell = async (over = {}) => (await d.payments.createPayment(m, { amountCents: 4990, customerName: 'Rita Lima', customerEmail: 'rita@t.test', customerDocument: CPF, actor: { type: 'public' }, ...over })).payment;
const all = (sql: string, p: unknown[] = []) => d.db.db().all(sql, p);
const run = (sql: string, p: unknown[] = []) => d.db.db().run(sql, p);
const order = async () => (await d.routes.listPixRoutes(m.id)).routes.map((r: any) => r.id).join('');

before(async () => {
  d = {
    db: require('../../src/lib/db'),
    users: require('../../src/lib/domain/users'),
    payments: require('../../src/lib/domain/payments'),
    partners: require('../../src/lib/providers'),
    routes: require('../../src/lib/domain/pix-route'),
    charge: require('../../src/lib/domain/pix-charge'),
    ab: require('../../src/lib/domain/pix-ab'),
    links: require('../../src/lib/domain/links'),
  };
  await d.db.migrate();
  await run("INSERT INTO settings (key, value) VALUES ('pix_new_accounts', 'all'), ('pix_routes_off', '+medusa')");
  const r = await d.users.registerMerchant({ name: 'Loja', email: 'l@t.test', password: 'senha12345', personType: 'pj', document: '11222333000181', legalName: 'Loja Ltda', responsibleName: 'Ana Souza', phone: '31999990000' });
  await run("UPDATE merchants SET status = 'approved' WHERE id = ?", [r.merchantId]);
  m = (await all('SELECT * FROM merchants WHERE id = ?', [r.merchantId]))[0];
  d.partners.setPixProviderForTests(partner('efi'), [partner('eleva', true), partner('medusa')]);
  d.charge.setChargeWaitForTests(60);
});

beforeEach(async () => {
  calls.length = 0;
  for (const k of ['efi', 'eleva', 'medusa']) mode[k] = 'ok';
  await run('DELETE FROM pix_route_failures');
  await run('UPDATE pix_ab_tests SET ended_at = started_at WHERE ended_at IS NULL');
  await d.routes.savePixOrder(m.id, ['1', '2', '3'], 'u');
});

test('a primeira recusa e a próxima gera o Pix, guardado em quem gerou', async () => {
  mode.efi = 'fail';
  const p = await sell();
  assert.equal(p.pix_code, 'PIX-eleva');
  assert.deepEqual(calls, ['efi', 'eleva']);
  const [ref] = await all('SELECT provider, provider_charge_id FROM payment_provider_refs WHERE payment_id = ?', [p.id]);
  assert.equal(ref.provider, 'eleva');
  assert.equal(ref.provider_charge_id, `eleva:${p.pix_txid}`, 'o txid guardado é o da cobrança que valeu');
  assert.deepEqual(await all('SELECT provider, saved_by, first FROM pix_route_failures'), [{ provider: 'efi', saved_by: 'eleva', first: 1 }]);
  assert.deepEqual(await d.routes.recentSwaps(m.id), [{ id: '1', saved: 1, lost: 0 }]);
  assert.deepEqual((await d.routes.acquirerHealth())[0].failures, { provider: 'efi', total: 1, saved: 1 });
  assert.equal((await all("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'provider.charge_failed'"))[0].n, 1);
});

test('demora demais conta como recusa, e a última da fila tem o tempo dela', async () => {
  mode.efi = 'slow';
  assert.equal((await sell()).pix_code, 'PIX-eleva');
  mode.eleva = 'fail';
  mode.medusa = 'slow';
  assert.equal((await sell()).pix_code, 'PIX-medusa');
});

test('todas recusam: nenhuma cobrança fica no banco e a venda conta como perdida', async () => {
  const [{ n }] = await all('SELECT COUNT(*) AS n FROM payments');
  for (const k of ['efi', 'eleva', 'medusa']) mode[k] = 'fail';
  await assert.rejects(sell(), /Não foi possível gerar o Pix/);
  assert.equal((await all('SELECT COUNT(*) AS n FROM payments'))[0].n, n);
  assert.deepEqual(await all('SELECT provider, saved_by, first FROM pix_route_failures ORDER BY provider'), [
    { provider: 'efi', saved_by: null, first: 1 }, { provider: 'eleva', saved_by: null, first: 0 }, { provider: 'medusa', saved_by: null, first: 0 },
  ]);
});

test('CPF errado volta para o comprador em vez de tentar outra adquirente', async () => {
  mode.efi = 'customer';
  await assert.rejects(sell(), /CPF ou CNPJ inválido/);
  assert.deepEqual(calls, ['efi']);
  assert.deepEqual(await all('SELECT id FROM pix_route_failures'), []);
});

test('reserva que exige CPF é pulada sem ele, e só é pedida ao comprador se não houver outra', async () => {
  mode.efi = 'fail';
  assert.equal((await sell({ customerDocument: null })).pix_code, 'PIX-medusa');
  assert.deepEqual(calls, ['efi', 'medusa']);
  mode.medusa = 'fail';
  const link = await d.links.createPaymentLink(m.id, 'Camiseta', '', 4990, 'u');
  await assert.rejects(sell({ customerDocument: null, paymentLinkId: link }), /informe também o e-mail e o CPF/);
  await assert.rejects(sell({ customerDocument: null, keepSale: true, actor: { type: 'api' } }), /Não foi possível gerar o Pix/, 'na API não há formulário para pedir');
});

test('a ordem salva vale, e a adquirente em manutenção é pulada sem perder o lugar', async () => {
  await d.routes.savePixOrder(m.id, ['3', '1', '2'], 'u');
  assert.equal(await order(), '312');
  mode.medusa = 'fail';
  assert.equal((await sell()).pix_code, 'PIX-efi');
  await d.routes.setPixRouteOn('3', false, 'adm');
  calls.length = 0;
  await sell();
  assert.deepEqual(calls, ['efi']);
  await d.routes.setPixRouteOn('3', true, 'adm');
  assert.equal(await order(), '312');
});

test('ordem automática: quem converte mais vem primeiro, abaixo de 40% vai para o fim', async () => {
  await d.routes.savePixOrder(m.id, ['1', '2', '3'], 'u', true);
  await run("INSERT OR REPLACE INTO settings (key, value) VALUES ('pix_route_rank', 'efi:0.2000,medusa:0.6100')");
  assert.equal(await order(), '321', 'sem vendas que bastem, a 2 fica no meio');
  assert.equal((await sell()).pix_code, 'PIX-medusa');
  await d.routes.setMerchantRoutes(m.id, ['efi', 'eleva', 'medusa'], 'efi', 'adm');
  const now = await d.routes.listPixRoutes(m.id);
  assert.deepEqual([now.current, now.auto], ['1', false], 'a principal marcada pela equipe vale mais');
});

test('o placar da ordem automática sai das vendas, no máximo uma vez por hora', async () => {
  await run("DELETE FROM settings WHERE key IN ('pix_route_rank', 'pix_route_rank_at')");
  await run("UPDATE payments SET expires_at = '2020-01-01T00:00:00.000Z'");
  const made = [];
  for (let i = 0; i < 20; i++) made.push(await sell());
  await run(`UPDATE payments SET status = 'paid', paid_at = created_at WHERE id IN (${made.slice(0, 20).map(() => '?').join()})`, made.map((p: any) => p.id));
  await d.routes.refreshRouteRank();
  const [{ value }] = await all("SELECT value FROM settings WHERE key = 'pix_route_rank'");
  assert.match(value, /^efi:(1\.0000|0\.\d{4})$/, 'só quem tem vendas suficientes');
  await run("UPDATE settings SET value = 'x' WHERE key = 'pix_route_rank'");
  await d.routes.refreshRouteRank();
  assert.equal((await all("SELECT value FROM settings WHERE key = 'pix_route_rank'"))[0].value, 'x');
});

test('teste A/B: uma venda para cada, a outra segura a recusa, e o placar é justo', async () => {
  await d.ab.startAbTest(m.id, ['1', '3'], 'u');
  await assert.rejects(d.ab.startAbTest(m.id, ['1', '2'], 'u'), /Já existe um teste/);
  const first = [await sell(), await sell(), await sell(), await sell()];
  assert.deepEqual(first.map((p) => p.pix_code), ['PIX-efi', 'PIX-medusa', 'PIX-efi', 'PIX-medusa']);
  mode.efi = 'fail';
  const saved = await sell();
  assert.equal(saved.pix_code, 'PIX-medusa');
  await run("UPDATE payments SET status = 'paid', paid_at = created_at WHERE id IN (?, ?)", [first[1].id, saved.id]);
  const t = await d.ab.currentAbTest(m.id);
  const pick = (s: any) => [s.id, s.done, s.paid, s.open, s.refused];
  assert.deepEqual(t.sides.map(pick), [['1', 1, 0, 2, 1], ['3', 1, 1, 1, 0]], 'a venda salva não conta a favor da outra');
  assert.deepEqual([t.winner, t.missing], [null, 98]);
  mode.eleva = mode.medusa = 'fail';
  calls.length = 0;
  await assert.rejects(sell());
  assert.equal(calls[0], 'medusa');
  assert.deepEqual((await d.ab.currentAbTest(m.id)).sides.map(pick), [['1', 1, 0, 2, 1], ['3', 2, 1, 1, 1]], 'a venda perdida conta só contra quem era a da vez');
  assert.doesNotMatch(JSON.stringify(await d.ab.currentAbTest(m.id)), /ef[ií]|medusa/i);
  await assert.rejects(d.ab.endAbTest(m.id, '2', 'u'), /não faz parte/);
  await d.ab.endAbTest(m.id, '3', 'u');
  assert.equal(await d.ab.currentAbTest(m.id), null);
  assert.equal(await order(), '312');
});

test('no teste A/B, o formulário pede o que qualquer uma das duas exige; venda da API sem CPF fica fora', async () => {
  assert.equal((await d.routes.pixNeeds(m.id)).payer, false);
  await d.ab.startAbTest(m.id, ['1', '2'], 'u');
  assert.equal((await d.routes.pixNeeds(m.id)).payer, true);
  for (let i = 0; i < 3; i++) assert.equal((await sell({ customerDocument: null, keepSale: true, actor: { type: 'api' } })).pix_code, 'PIX-efi');
  assert.deepEqual((await d.ab.currentAbTest(m.id)).sides.map((s: any) => s.open), [0, 0]);
});

test('com uma das duas em manutenção o teste espera, e a equipe trocar a principal encerra', async () => {
  await d.ab.startAbTest(m.id, ['1', '3'], 'u');
  await d.routes.setPixRouteOn('3', false, 'adm');
  for (let i = 0; i < 2; i++) assert.equal((await sell()).pix_code, 'PIX-efi');
  const t = await d.ab.currentAbTest(m.id);
  assert.deepEqual(t.sides.map((s: any) => [s.open, s.paused]), [[0, false], [0, true]]);
  await d.routes.setPixRouteOn('3', true, 'adm');
  await d.routes.setMerchantRoutes(m.id, ['efi', 'eleva', 'medusa'], 'efi', 'adm');
  assert.ok(await d.ab.currentAbTest(m.id), 'salvar sem trocar a principal não mexe no teste');
  await d.routes.setMerchantRoutes(m.id, ['efi', 'eleva', 'medusa'], 'eleva', 'adm');
  assert.equal(await d.ab.currentAbTest(m.id), null);
  assert.equal((await sell()).pix_code, 'PIX-eleva');
});

test('só há vencedor com vendas suficientes e diferença maior que a sorte', () => {
  const w = d.ab.abWinner;
  assert.equal(w({ done: 49, paid: 49 }, { done: 200, paid: 10 }), null);
  assert.equal(w({ done: 60, paid: 30 }, { done: 60, paid: 26 }), null);
  assert.equal(w({ done: 100, paid: 60 }, { done: 100, paid: 35 }), 'a');
  assert.equal(w({ done: 100, paid: 35 }, { done: 100, paid: 60 }), 'b');
  assert.equal(w({ done: 60, paid: 0 }, { done: 60, paid: 0 }), null);
});
