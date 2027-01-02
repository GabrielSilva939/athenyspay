import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'athenys-taxa-rotas-')), 'taxa.db');
process.env.PIX_KEY = 'chacalpay@teste.com.br';
process.env.PIX_ALLOW_WITHOUT_SPLIT = 'true';
process.env.APP_URL = 'https://loja.exemplo';
delete process.env.PIX_PROVIDER;

let d: any;
let a: any;
let b: any;

const partner = (name: string, needsPayer = false) => ({
  name,
  needsPayer,
  capabilities: { subaccount: false, split: false, payout: true },
  createSubaccount: async () => ({ ref: 'x' }),
  createCharge: async (i: any) => ({ providerChargeId: `${name}:${i.txid}`, copyPaste: `PIX-${name}` }),
  getCharge: async () => ({ state: 'pending', amountCents: 4990 }),
  payout: async () => ({ ref: 'x' }),
});

async function loja(n: number, document: string) {
  const r = await d.users.registerMerchant({ name: `Loja ${n}`, email: `t${n}@t.test`, password: 'senha12345', personType: 'pj', document, legalName: `Loja ${n} Ltda`, responsibleName: 'Ana Souza', phone: '31999990000' });
  await d.db.db().run("UPDATE merchants SET status = 'approved' WHERE id = ?", [r.merchantId]);
  return d.db.db().first('SELECT * FROM merchants WHERE id = ?', [r.merchantId]);
}
const pay = async (m: any, over = {}) => (await d.payments.createPayment(m, { amountCents: 50000, customerName: 'Rita Lima', customerEmail: 'rita@t.test', customerDocument: '52998224725', actor: { type: 'public' }, ...over })).payment;
const account = async (m: any) => (await d.routes.routesByMerchant()).accounts.find((x: any) => x.id === m.id);

before(async () => {
  d = {
    db: require('../../src/lib/db'),
    users: require('../../src/lib/domain/users'),
    payments: require('../../src/lib/domain/payments'),
    ledger: require('../../src/lib/domain/ledger'),
    fee: require('../../src/lib/domain/withdrawal-fee'),
    routes: require('../../src/lib/domain/pix-route'),
    partners: require('../../src/lib/providers'),
    eleva: require('../../src/lib/providers/eleva'),
    hook: require('../../src/lib/providers/eleva-webhook'),
  };
  await d.db.migrate();
  [a, b] = [await loja(1, '11222333000181'), await loja(2, '11444777000161')];
  for (const m of [a, b]) await d.payments.markPaid((await pay(m)).id, 'simulation');
});
after(() => d.partners.setPixProviderForTests(undefined));

test('taxa de saque: padrão, mudança da padrão e devolução do que foi cobrado', async () => {
  const saldo = () => d.ledger.getBalanceCents(b.id);
  const antes = await saldo();
  const pedido = await d.ledger.requestWithdrawal(b, 5000, 'chave@teste.com');
  assert.equal(await saldo(), antes - 6000);
  await d.fee.setDefaultWithdrawalFee(1500, 'adm');
  await d.ledger.requestWithdrawal(b, 5000, 'chave@teste.com');
  assert.equal(await saldo(), antes - 6000 - 6500);
  await d.ledger.reviewWithdrawal(pedido, 'reject', 'adm', 'teste');
  assert.equal(await saldo(), antes - 6500, 'o saque antigo devolve os R$ 10,00 cobrados nele, não os R$ 15,00 de agora');
});

test('taxa de saque própria de uma loja vale mais que a padrão, e vazia volta para ela', async () => {
  await d.fee.setMerchantWithdrawalFee(a.id, 2000, 'adm');
  assert.deepEqual(await d.fee.withdrawalFee(a.id), { cents: 2000, own: true, standard: 1500 });
  assert.equal((await d.fee.withdrawalFee(b.id)).cents, 1500);
  const antes = await d.ledger.getBalanceCents(a.id);
  await d.ledger.requestWithdrawal(a, 5000, 'chave@teste.com');
  assert.equal(await d.ledger.getBalanceCents(a.id), antes - 7000);
  await d.fee.setMerchantWithdrawalFee(a.id, 0, 'adm');
  assert.equal((await d.fee.withdrawalFee(a.id)).cents, 0, 'zero é uma taxa, não é vazio');
  await d.fee.setMerchantWithdrawalFee(a.id, null, 'adm');
  assert.equal((await d.fee.withdrawalFee(a.id)).cents, 1500);
  await assert.rejects(d.fee.setDefaultWithdrawalFee(10001, 'adm'), /R\$ 0,00 a R\$ 100,00/);
  await assert.rejects(d.fee.setMerchantWithdrawalFee(a.id, -1, 'adm'), /R\$ 0,00 a R\$ 100,00/);
  await assert.rejects(d.fee.setMerchantWithdrawalFee('nada', 500, 'adm'), /não encontrada/);
});

test('conta nova começa sem rota e não gera Pix até a equipe liberar', async () => {
  d.partners.setPixProviderForTests(partner('efi'), [partner('eleva', true), partner('eleva2', true), partner('medusa')]);
  await assert.rejects(pay(a), (e: any) => e.code === 'no_pix_route' && !/ef[ií]|eleva/i.test(e.message));
  assert.equal(await d.routes.acquirerNotice(a.id), 'blocked');
  assert.deepEqual(await d.routes.listPixRoutes(a.id), { routes: [], current: null, paused: null, auto: false });

  await d.routes.setMerchantRoutes(a.id, ['eleva', 'eleva2'], 'eleva2', 'adm');
  assert.equal((await pay(a)).pix_code, 'PIX-eleva2');
  const { routes, current } = await d.routes.listPixRoutes(a.id);
  assert.deepEqual(routes.map((r: any) => r.label), ['Adquirente 5', 'Adquirente 2'], 'só as liberadas, pelo número');
  assert.equal(current, '5');
  await assert.rejects(d.routes.savePixOrder(a.id, ['1'], 'u'), /não está disponível/);
  await d.routes.savePixOrder(a.id, ['2'], 'u');
  assert.equal((await pay(a)).pix_code, 'PIX-eleva');
});

test('venda pela API sem os dados do comprador não sai por uma rota que a conta não tem', async () => {
  await assert.rejects(pay(a, { keepSale: true, customerDocument: null }), /CPF ou CNPJ/);
  await d.routes.setMerchantRoutes(a.id, ['efi', 'eleva'], 'eleva', 'adm');
  assert.equal((await pay(a, { keepSale: true, customerDocument: null })).pix_code, 'PIX-efi');
});

test('desligar para todos passa cada conta para a próxima liberada dela, e só dela', async () => {
  await d.routes.setMerchantRoutes(a.id, ['eleva', 'eleva2'], 'eleva', 'adm');
  await d.routes.setMerchantRoutes(b.id, ['eleva'], null, 'adm');
  await d.routes.setPixRouteOn('2', false, 'adm');
  assert.equal((await pay(a)).pix_code, 'PIX-eleva2');
  assert.deepEqual(await d.routes.acquirerNotice(a.id), { label: 'Adquirente 2', using: 'Adquirente 5' });
  await assert.rejects(pay(b), (e: any) => e.code === 'no_pix_route');
  assert.deepEqual([(await account(a)).using, (await account(b)).using], ['eleva2', '']);
  await d.routes.setPixRouteOn('2', true, 'adm');
  assert.equal((await pay(b)).pix_code, 'PIX-eleva');
  assert.equal((await pay(a)).pix_code, 'PIX-eleva', 'a principal volta sozinha');
});

test('rota ainda escondida não aparece para liberar, e a liberação dela não se perde', async () => {
  await d.db.db().run('INSERT INTO merchant_pix_grants (merchant_id, provider, created_at) VALUES (?, ?, ?)', [b.id, 'medusa', 'x']);
  assert.ok(!(await d.routes.routeOptions()).some((o: any) => o.provider === 'medusa'));
  await d.routes.setMerchantRoutes(b.id, ['efi', 'medusa', 'inventada'], null, 'adm');
  assert.deepEqual((await account(b)).granted, ['efi']);
  await d.routes.setPixRouteOn('3', true, 'adm');
  assert.deepEqual((await account(b)).granted.sort(), ['efi', 'medusa']);
});

test('nome da rota só aparece para a equipe', async () => {
  await d.routes.nameRoute('5', 'conta B', 'adm');
  assert.equal((await d.routes.platformPixRoutes()).find((r: any) => r.id === '5').institution, 'conta B');
  assert.doesNotMatch(JSON.stringify(await d.routes.listPixRoutes(a.id)), /conta B|eleva/i);
});

test('conta nova pode começar com todas, se a equipe quiser', async () => {
  await d.routes.setNewAccountsGetRoutes(true, 'adm');
  const c = await loja(3, '45997418000153');
  assert.equal((await pay(c)).pix_code, 'PIX-efi');
  await d.routes.setNewAccountsGetRoutes(false, 'adm');
});

test('na atualização, quem já existia continua vendendo e a escolha feita à mão é respeitada', async () => {
  const run = (sql: string, p: unknown[] = []) => d.db.db().run(sql, p);
  await run("DELETE FROM settings WHERE key = 'pix_grants_v2'");
  await run("DELETE FROM audit_logs WHERE action = 'pix_route.grants_changed' AND merchant_id <> ?", [a.id]);
  await d.routes.setMerchantRoutes(a.id, ['eleva2'], null, 'adm');
  await d.routes.setMerchantRoutes(b.id, [], null, 'adm');
  await run('DELETE FROM merchant_pix_grants WHERE merchant_id = ?', [b.id]);
  await d.db.migrate();
  assert.deepEqual((await account(a)).granted, ['eleva2']);
  assert.equal((await account(b)).granted.length, 4, 'escolha vazia era defeito da tela antiga: volta com todas');
  await run('DELETE FROM merchant_pix_grants WHERE merchant_id = ?', [b.id]);
  await d.db.migrate();
  assert.equal((await account(b)).granted.length, 0, 'só roda uma vez');
});

test('cada conta da Eleva tem chaves, endereço de aviso e assinatura próprios', async () => {
  const env = { APP_URL: 'https://loja.exemplo', ELEVA_API_TOKEN: 'um', ELEVA_CLIENT_ID: 'c1', ELEVA3_API_TOKEN: 'tres', ELEVA3_CLIENT_ID: 'c3' };
  const url = (r: string) => d.eleva.elevaConfigFromEnv(env, r)?.webhookUrl;
  assert.equal(url('eleva'), 'https://loja.exemplo/api/webhooks/eleva');
  assert.equal(url('eleva3'), 'https://loja.exemplo/api/webhooks/eleva/eleva3');
  assert.equal(d.eleva.elevaConfigFromEnv(env, 'eleva2'), null);

  Object.assign(process.env, env);
  const send = (route: string, token: string) => {
    const body = JSON.stringify({ event: 'outro.evento', data: {} });
    const t = Math.floor(Date.now() / 1000);
    const v1 = crypto.createHmac('sha256', token).update(`${t}.${body}`).digest('hex');
    return d.hook.handleElevaWebhook(route, new Request('https://loja.exemplo', { method: 'POST', body, headers: { 'x-webhook-signature-v2': `t=${t},v1=${v1}` } }));
  };
  assert.equal((await send('eleva3', 'tres')).status, 204);
  assert.equal((await send('eleva3', 'um')).status, 401, 'o token de outra conta não vale');
  assert.equal((await send('eleva2', 'um')).status, 401);
  assert.equal((await send('constructor', 'um')).status, 404);
});

test('o banco local recusa a consulta que o D1 recusaria', () => {
  const parts = (n: number) => Array.from({ length: n }, (_, i) => `SELECT ${i}`).join(' UNION ALL ');
  const { withinD1Limits } = d.db;
  assert.equal(withinD1Limits(parts(5)), parts(5));
  assert.throws(() => withinD1Limits(parts(6)), /D1/);
});

test('saque mínimo: a equipe muda e vale no próximo pedido', async () => {
  const c = await loja(93, '19131243000197');
  await d.ledger.addLedgerEntry(c.id, 'adjustment', 'min1', 870, 'Teste');
  await d.fee.setMerchantWithdrawalFee(c.id, 0, 'adm');
  await assert.rejects(d.ledger.requestWithdrawal(c, 500, 'chave@teste.com'), /mínimo é R\$\s50,00/);
  await assert.rejects(d.fee.setWithdrawalMin(99, 'adm'), /R\$ 1,00 a R\$ 1\.000,00/);
  await d.fee.setWithdrawalMin(500, 'adm');
  const id = await d.ledger.requestWithdrawal(c, 500, 'chave@teste.com');
  assert.equal(await d.ledger.getBalanceCents(c.id), 370);
  await d.ledger.reviewWithdrawal(id, 'approve', 'adm');
  await d.ledger.reviewWithdrawal(id, 'paid', 'adm');
  assert.equal(await d.ledger.getBalanceCents(c.id), 370);
});

test('pedidos de saque ao mesmo tempo nunca passam do saldo', async () => {
  const c = await loja(94, '11222333000262');
  await d.ledger.addLedgerEntry(c.id, 'adjustment', 'min2', 2000, 'Teste');
  await d.fee.setMerchantWithdrawalFee(c.id, 100, 'adm');
  const r = await Promise.allSettled(Array.from({ length: 6 }, () => d.ledger.requestWithdrawal(c, 800, 'chave@teste.com')));
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 2);
  assert.equal(await d.ledger.getBalanceCents(c.id), 200);
  assert.equal((await d.db.db().first('SELECT COUNT(*) AS n FROM withdrawals WHERE merchant_id = ?', [c.id])).n, 2);
});
