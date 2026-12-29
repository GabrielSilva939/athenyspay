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
  d = { dbmod, users: require('../../src/lib/domain/users'), api: require('../../src/lib/domain/checkout-api'), payments: require('../../src/lib/domain/payments'), settings: require('../../src/lib/domain/settings') };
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

test('a escolha do painel vale quando a chamada não diz nada, e a chamada pode mudar', async () => {
  await d.api.saveCheckoutApiSettings(merchant.id, { ask: { customer: false, document: false, address: true }, returnUrl: 'https://loja.com.br/obrigado' }, 'usr_x');
  const a = await d.api.createCheckout(merchant, full);
  assert.deepEqual(a.order.ask, { customer: false, document: false, address: true });
  assert.equal(a.order.returnUrl, 'https://loja.com.br/obrigado');
  const b = await d.api.createCheckout(merchant, { ...full, collect: { address: false } });
  assert.equal(b.order.ask.address, false);
  await assert.rejects(d.api.saveCheckoutApiSettings(merchant.id, { ask: NONE, returnUrl: 'javascript:alert(1)' }, 'usr_x'));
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
