import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ASK_ALL, readBuyer } from '../../src/lib/handoff';
import { STORE_FIELDS, formCode, formTag, storeFields } from '../../src/lib/own-store-code';

const NONE = { customer: false, document: false, address: false };
const URL = 'https://checkout/l/lnk_abc';

test('todo campo do formulário pronto é lido pelo checkout', () => {
  const values: Record<string, string> = { nome: 'Ana Souza', email: 'ana@loja.com', celular: '(11) 98888-7777', cpf: '529.982.247-25', cep: '70040-010', rua: 'Rua A', numero: '10', complemento: 'Casa 2', bairro: 'Centro', cidade: 'Unaí', uf: 'mg' };
  assert.deepEqual(STORE_FIELDS.map((f) => f.name).sort(), Object.keys(values).sort());
  const buyer = readBuyer(Object.entries(values))!;
  assert.deepEqual({ ...buyer }, { name: 'Ana Souza', company: '', email: 'ana@loja.com', phone: '11988887777', document: '52998224725', zip: '70040010', street: 'Rua A', number: '10', complement: 'Casa 2', district: 'Centro', city: 'Unaí', state: 'MG' });
});

test('o código leva só o que a loja pede e nunca um dado preenchido', () => {
  const all = formCode(URL, NONE);
  assert.match(all, /^<form action="https:\/\/checkout\/l\/lnk_abc\/pedido" method="post">/);
  assert.equal(all.match(/<input /g)!.length, STORE_FIELDS.length);
  assert.doesNotMatch(all, /value=/);
  assert.equal(formTag(URL), all.split('\n')[0]);
  assert.deepEqual(storeFields({ ...NONE, address: true, customer: true }).map((f) => f.name), ['cpf']);
  assert.doesNotMatch(formCode(URL, { ...NONE, document: true }), /name="cpf"/);
});

test('com a Athenys pedindo tudo, basta o botão para o checkout', () => {
  assert.equal(formCode(URL, ASK_ALL), '<a href="https://checkout/l/lnk_abc">Comprar agora</a>');
});
