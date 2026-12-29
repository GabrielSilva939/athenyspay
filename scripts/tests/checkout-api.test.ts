import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'athenys-chk-')), 'c.db');
process.env.ALLOW_LOCAL_WEBHOOKS = 'true';
process.env.PIX_KEY = 'athenys@teste.com.br';
const serverOnly = require.resolve('server-only');
require.cache[serverOnly] = { id: serverOnly, filename: serverOnly, loaded: true, exports: {} } as any;

const NONE = { customer: false, document: false, address: false };
const customer = { name: 'Marina Duarte', email: 'marina@email.com', phone: '(61) 99999-0000', cpf: '529.982.247-25' };
const address = { cep: '70040-010', rua: 'SBN Quadra 1', numero: 100, bairro: 'Asa Norte', cidade: 'Brasília', uf: 'df' };
const shipping = { name: 'Transportadora', amount: 8990, min_days: 5, max_days: 9 };
const items = [{ name: 'Poltrona', details: 'Terracota', amount: 189000, quantity: 1 }, { name: 'Almofada', amount: 5000, quantity: 2 }];
const full = { items, customer, address, shipping, discount: 1000, external_reference: '1042' };

let d: any;
let merchant: any;
const form = (o: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(o)) fd.set(k, v);
  return fd;
};
const rejects = (p: Promise<unknown>, code: string, text?: RegExp) => assert.rejects(p, (e: any) => e.code === code && (!text || text.test(e.message)));

before(async () => {
  const dbmod = require('../../src/lib/db');
  await dbmod.migrate();
  d = { dbmod, users: require('../../src/lib/domain/users'), api: require('../../src/lib/domain/checkout-api'), stores: require('../../src/lib/domain/stores'), payments: require('../../src/lib/domain/payments'), settings: require('../../src/lib/domain/settings') };
  await d.settings.setSetting('pix_key', 'athenys@teste.com.br');
  const { merchantId } = await d.users.registerMerchant({ name: 'Casa Olimpo', email: 'loja@teste.com', password: 'senha12345' });
  merchant = await d.users.getMerchantById(merchantId);
});

test('loja que já pediu tudo: nada é perguntado e o formulário não troca os dados dela', async () => {
  const c = await d.api.createCheckout(merchant, { ...full, collect: NONE });
  const out = d.api.serializeCheckout(c);
  assert.equal(out.amount_cents, 189000 + 10000 - 1000 + 8990);
  assert.match(out.url, /\/c\/chk_[0-9a-f]{24}$/);
  assert.deepEqual(out.collect, NONE);
  const p = await d.api.payCheckout(c.id, form({ name: 'Outra Pessoa', document: '11144477735', zip: '01310100', number: '9' }), {});
  assert.equal(p.amount_cents, out.amount_cents);
  assert.equal(p.customer_name, 'Marina Duarte');
  assert.equal(p.customer_document, '52998224725');
  const meta = JSON.parse(p.metadata);
  assert.equal(meta.checkout_id, c.id);
  assert.equal(meta.external_reference, '1042');
  const bought = await d.api.getCheckoutPurchase(p.id);
  assert.equal(bought.buyer.city, 'Brasília');
  // Clicar de novo devolve o mesmo Pix.
  assert.equal((await d.api.payCheckout(c.id, form({}), {})).id, p.id);
  await d.payments.markPaid(p.id, 'test');
  const paid = await d.api.getCheckout(c.id, merchant.id);
  assert.equal(d.api.serializeCheckout(paid).status, 'paid');
  await rejects(d.api.payCheckout(c.id, form({}), {}), 'already_paid');
  assert.equal(await d.api.getCheckout(c.id, 'mer_outra'), null);
});

test('loja que já pede e esquece um dado recebe o nome do campo', async () => {
  const { cep: _, numero: __, ...partial } = address;
  await rejects(d.api.createCheckout(merchant, { ...full, address: partial, collect: NONE }), 'missing_address', /CEP.*número/);
  await rejects(d.api.createCheckout(merchant, { ...full, customer: { email: 'a@b.com' }, collect: NONE }), 'missing_customer');
  await rejects(d.api.createCheckout(merchant, { ...full, customer: { ...customer, cpf: '123' }, collect: NONE }), 'invalid_checkout', /CPF/);
  await rejects(d.api.createCheckout(merchant, { ...full, customer: { ...customer, email: 'marina@' }, collect: NONE }), 'invalid_checkout', /email/);
  await rejects(d.api.createCheckout(merchant, { ...full, collect: { cpf: false } }), 'invalid_checkout', /collect\.cpf/);
  await rejects(d.api.createCheckout(merchant, { items, collect: { address: true } }), 'invalid_checkout', /shipping/);
});

test('a Athenys pede o que a loja não pediu, e o servidor exige', async () => {
  const c = await d.api.createCheckout(merchant, { items, shipping: [shipping, { name: 'Expressa', amount: 15000 }], customer: { name: 'Marina Duarte' }, collect: { customer: false, document: true, address: true } });
  const where = { zip: '70040010', street: 'SBN Quadra 1', number: '100', district: 'Asa Norte', city: 'Brasília', state: 'DF' };
  await assert.rejects(d.api.payCheckout(c.id, form(where), {}), /CPF ou CNPJ/);
  await assert.rejects(d.api.payCheckout(c.id, form({ document: '52998224725' }), {}), /CEP/);
  const p = await d.api.payCheckout(c.id, form({ ...where, document: '529.982.247-25', shippingMethod: 'f2' }), {});
  assert.equal(p.amount_cents, 199000 + 15000);
  const out = d.api.serializeCheckout(await d.api.getCheckout(c.id));
  assert.equal(out.shipping[0].name, 'Expressa');
  assert.equal(out.address.zip, '70040010');
});

const settle = () => new Promise((ok) => setTimeout(ok, 20));
const newStore = (name: string, input: Record<string, unknown> = {}, m = merchant) =>
  d.stores.createStore(m.id, name, 'usr_x').then((s: any) =>
    d.stores.saveStore(m.id, s.id, { name, color: null, mode: 'checkout', ask: NONE, returnUrl: '', postbackUrl: '', ...input }, 'usr_x'));

test('a escolha da loja vale quando a chamada não diz nada, e a chamada pode mudar', async () => {
  const s = await newStore('Casa Olimpo', { ask: { customer: false, document: false, address: true }, returnUrl: 'https://loja.com.br/obrigado' });
  const a = await d.api.createCheckout(merchant, full, s.id);
  assert.deepEqual(a.order.ask, { customer: false, document: false, address: true });
  assert.equal(a.order.returnUrl, 'https://loja.com.br/obrigado');
  const b = await d.api.createCheckout(merchant, { ...full, collect: { address: false } }, s.id);
  assert.equal(b.order.ask.address, false);
  await assert.rejects(newStore('X Ruim', { returnUrl: 'javascript:alert(1)' }));
  await assert.rejects(newStore('X Ruim', { postbackUrl: 'ftp://loja.com.br/x' }));
});

test('cada loja da mesma conta só enxerga os próprios pedidos', async () => {
  const a = await newStore('Loja A', { color: '#112233', postbackUrl: 'https://a.com.br/aviso' });
  const b = await newStore('Loja B');
  const c = await d.api.createCheckout(merchant, full, a.id);
  assert.equal(c.order.storeId, a.id);
  assert.equal(c.order.postbackUrl, 'https://a.com.br/aviso');
  assert.equal(await d.api.getCheckout(c.id, merchant.id, b.id), null);
  assert.equal((await d.api.getCheckout(c.id, merchant.id, a.id)).id, c.id);
  const p = await d.api.payCheckout(c.id, form({}), {});
  assert.equal(await d.payments.getPaymentForMerchant(merchant.id, p.id, b.id), null);
  assert.equal((await d.payments.getPaymentForMerchant(merchant.id, p.id, a.id)).id, p.id);
  assert.deepEqual((await d.payments.listPayments({ merchantId: merchant.id, storeId: a.id })).map((x: any) => x.id), [p.id]);
  assert.deepEqual(await d.payments.listPayments({ merchantId: merchant.id, storeId: b.id }), []);
  assert.deepEqual(await d.stores.storeOfPayment(p.id), { id: a.id, name: 'Loja A' });
  await d.payments.markPaid(p.id, 'test');
  const sum = (await d.stores.listStores(merchant.id)).find((s: any) => s.id === a.id);
  assert.equal(sum.paidCount, 1);
  assert.equal(sum.paidCents, p.amount_cents);
  // A marca é da loja, e a cor que ela não definiu vem da conta.
  const brand = (id: string) => d.stores.loadStoreBrand(merchant.id, id).then((r: any) => d.stores.brandOf({ ...merchant, brand_color: '#aabbcc' }, r));
  assert.deepEqual(await brand(a.id), { name: 'Loja A', logo: null, color: '#112233' });
  assert.equal((await brand(b.id)).color, '#aabbcc');
});

test('a chave diz a loja; chave da conta usa a primeira loja ou a indicada, nunca a de outro vendedor', async () => {
  const [first] = await d.stores.listStores(merchant.id);
  const b = (await d.stores.listStores(merchant.id)).at(-1);
  assert.equal((await d.api.createCheckout(merchant, { ...full, collect: NONE })).order.storeId, first.id);
  assert.equal((await d.api.createCheckout(merchant, { ...full, collect: NONE, store: b.id })).order.storeId, b.id);
  await rejects(d.api.createCheckout(merchant, { ...full, store: first.id }, b.id), 'store_mismatch');
  const { merchantId } = await d.users.registerMerchant({ name: 'Outro Vendedor', email: 'outro@teste.com', password: 'senha12345' });
  const other = await d.users.getMerchantById(merchantId);
  await rejects(d.api.createCheckout(other, { ...full, store: first.id }), 'store_not_found');
  await assert.rejects(d.stores.saveStore(other.id, first.id, { name: 'Roubo', color: null, mode: 'pix', ask: NONE, returnUrl: '', postbackUrl: '' }, 'usr_y'), /não encontrada/);
  await assert.rejects(d.stores.archiveStore(other.id, first.id, 'usr_y'), /não encontrada/);
  assert.deepEqual(await d.stores.listStoreKeys(other.id, first.id), []);
});

test('pedido recusado aparece na loja com o motivo e some no próximo pedido certo', async () => {
  const s = await newStore('Loja Erro');
  await rejects(d.api.createCheckout(merchant, { ...full, customer: {} }, s.id), 'missing_customer');
  await settle();
  assert.match((await d.stores.getStore(merchant.id, s.id)).lastError, /customer\.name/);
  await d.api.createCheckout(merchant, full, s.id);
  await settle();
  const now = await d.stores.getStore(merchant.id, s.id);
  assert.equal(now.lastError, null);
  assert.ok(now.lastOrderAt);
});

test('pedido de exemplo mostra o checkout e nunca gera Pix; loja desconectada para de receber', async () => {
  const s = await newStore('Loja Exemplo');
  const c = await d.api.createSampleCheckout(s);
  await rejects(d.api.payCheckout(c.id, form({}), {}), 'sample_checkout');
  assert.equal((await d.stores.getStore(merchant.id, s.id)).lastOrderAt, null);
  const real = await d.api.createCheckout(merchant, full, s.id);
  await d.stores.archiveStore(merchant.id, s.id, 'usr_x');
  await rejects(d.api.createCheckout(merchant, full, s.id), 'store_not_found');
  // O comprador que já estava no checkout ainda consegue pagar.
  assert.equal((await d.api.payCheckout(real.id, form({}), {})).status, 'pending');
});

test('quem já tinha configurado antes das lojas começa com uma loja igual, uma vez só', async () => {
  const { merchantId } = await d.users.registerMerchant({ name: 'Antiga', email: 'antiga@teste.com', password: 'senha12345' });
  await d.dbmod.db().run("INSERT INTO checkout_api_settings (merchant_id, ask_customer, ask_document, ask_address, return_url, updated_at) VALUES (?, 0, 1, 0, 'https://antiga.com.br/ok', '2026-12-29T12:00:00.000Z')", [merchantId]);
  await d.dbmod.migrate();
  await d.dbmod.migrate();
  const list = await d.stores.listStores(merchantId);
  assert.equal(list.length, 1);
  assert.deepEqual([list[0].name, list[0].ask, list[0].returnUrl], ['Antiga', { customer: false, document: true, address: false }, 'https://antiga.com.br/ok']);
  await d.stores.archiveStore(merchantId, list[0].id, 'usr_x');
  await d.dbmod.migrate();
  assert.equal((await d.stores.listStores(merchantId)).length, 0);
});

test('valores, endereços e chaves reservadas são conferidos; pedido sem entrega não tem endereço', async () => {
  for (const wrong of [
    { items: [] },
    { items: [{ name: 'X', amount: 10.5 }] },
    { items: [{ name: 'X', amount: 1000, quantity: 0 }] },
    { items: [{ name: 'X', amount: 1000, image_url: 'javascript:alert(1)' }] },
    { items, discount: 199000 },
    { items, return_url: 'javascript:alert(1)' },
    { items, metadata: { checkout_id: 'x' } },
  ]) await rejects(d.api.createCheckout(merchant, { ...wrong, customer, collect: NONE }), 'invalid_checkout');
  await assert.rejects(d.api.createCheckout(merchant, { ...full, collect: NONE, postback_url: 'ftp://loja.com.br/x' }));
  const c = await d.api.createCheckout(merchant, { items, customer, address, collect: { customer: false, document: false } });
  assert.equal(d.api.serializeCheckout(c).address, null);
  assert.equal((await d.api.payCheckout(c.id, form({}), {})).amount_cents, 199000);
});

test('Pix vencido libera outro, e checkout vencido não cobra', async () => {
  const c = await d.api.createCheckout(merchant, { ...full, collect: NONE });
  const first = await d.api.payCheckout(c.id, form({}), {});
  await d.dbmod.db().run("UPDATE payments SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?", [first.id]);
  const second = await d.api.payCheckout(c.id, form({}), {});
  assert.notEqual(second.id, first.id);
  assert.equal(second.status, 'pending');
  const old = await d.api.createCheckout(merchant, { ...full, collect: NONE });
  await d.dbmod.db().run("UPDATE checkout_sessions SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?", [old.id]);
  assert.equal(d.api.checkoutStatus(await d.api.getCheckout(old.id)), 'expired');
  await rejects(d.api.payCheckout(old.id, form({}), {}), 'checkout_expired');
});

test('a foto da loja sai pelo endereço do checkout; o que não é imagem volta para o endereço original', async () => {
  const { GET } = require('../../src/app/api/public/checkout-foto/[id]/[n]/route');
  const server = http.createServer((q, r) => {
    r.setHeader('content-type', q.url === '/foto.png' ? 'image/png' : 'text/html');
    if (q.url === '/muda.png') r.writeHead(302, { location: '/foto.png' });
    r.end('conteudo');
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  try {
    const c = await d.api.createCheckout(merchant, { items: ['/foto.png', '/pagina', '/muda.png'].map((u) => ({ name: 'X', amount: 1000, image_url: base + u })), customer, collect: { customer: false, document: false } });
    const get = (n: string) => GET(new Request('http://x/'), { params: Promise.resolve({ id: c.id, n }) });
    const photo = await get('0');
    assert.equal(photo.status, 200);
    assert.equal(photo.headers.get('content-type'), 'image/png');
    assert.equal(await photo.text(), 'conteudo');
    for (const n of ['1', '2']) assert.equal((await get(n)).status, 302);
    assert.equal((await get('3')).status, 404);
  } finally {
    server.close();
  }
});

test('o código do painel não leva cliente fixo e envia os dados de cada comprador', async () => {
  const { exampleCode } = require('../../src/lib/checkout-api-example');
  const pedido = (i: number) => ({
    numero: 2000 + i, total: 199.9,
    itens: [{ nome: `Produto ${i}`, variacao: undefined, preco: 89.9, quantidade: 2 }],
    frete: { nome: 'Correios', valor: 19.9, prazoMinimo: 2, prazoMaximo: 5 },
    cliente: { nome: `Cliente ${'ABC'[i]} Souza`, email: `c${i}@teste.com`, celular: `(61) 9999${i}-0000`, cpf: ['529.982.247-25', '111.444.777-35', '123.456.789-09'][i] },
    endereco: { cep: '70040-010', rua: `Rua ${i}`, numero: i + 1, bairro: 'Centro', cidade: 'Brasília', uf: 'DF' },
  });
  const run = async (code: string, fn: string, p: object) => {
    let sent: any;
    const fetch = async (_: string, o: any) => { sent = JSON.parse(o.body); return { ok: true, json: async () => ({ url: 'x' }) }; };
    await new Function('fetch', 'process', `${code.replace('export ', '')}\nreturn ${fn};`)(fetch, { env: { ATHENYS_KEY: 'k' } })(p);
    return sent;
  };
  for (let n = 0; n < 8; n++) {
    const ask = { customer: !!(n & 1), document: !!(n & 2), address: !!(n & 4) };
    const s = await newStore(`Loja código ${n}`);
    await d.stores.saveStore(merchant.id, s.id, { name: s.name, color: null, mode: 'checkout', ask, returnUrl: 'https://loja.com.br/ok', postbackUrl: '' }, 'usr_x');
    for (const lang of ['js', 'php'] as const) for (const mode of ['checkout', 'pix'] as const) assert.doesNotMatch(exampleCode(lang, 'https://x/api/v1', ask, mode), /Marina|52998224725|Poltrona|PEDIDO-1042|sualoja/);
    for (let i = 0; i < 3; i++) {
      const o = (await d.api.createCheckout(merchant, await run(exampleCode('js', 'https://x/api/v1', ask), 'pagarComAthenys', pedido(i)), s.id)).order;
      assert.deepEqual([o.reference, o.items[0].name, o.items[0].cents, o.shipping[0].cents, o.returnUrl, o.ask], [String(2000 + i), `Produto ${i}`, 8990, 1990, 'https://loja.com.br/ok', ask]);
      assert.equal(o.buyer?.name ?? '', ask.customer ? '' : pedido(i).cliente.nome);
      assert.equal(o.buyer?.document ?? '', ask.document ? '' : pedido(i).cliente.cpf.replace(/\D/g, ''));
      assert.equal(o.buyer?.street ?? '', ask.address ? '' : `Rua ${i}`);
    }
  }
  const pix = await run(exampleCode('js', 'https://x/api/v1', NONE, 'pix'), 'gerarPixAthenys', pedido(2));
  assert.deepEqual([pix.amount, pix.customer.name, pix.external_reference], [19990, 'Cliente C Souza', '2002']);
});
