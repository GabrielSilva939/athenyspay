import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hideDocument, hidePhone, packHandoff, publicQuery, readBuyer, unpackHandoff } from '../../src/lib/handoff';
import { GET, POST } from '../../src/app/l/[id]/pedido/route';

const params = { params: Promise.resolve({ id: 'lnk_abc' }) };
const post = (body: Record<string, string>, query = '') =>
  POST(new Request(`https://checkout/l/lnk_abc/pedido${query}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString() }), params);

test('lê os campos da loja em português, com máscara, acento e +55', () => {
  const b = readBuyer(Object.entries({ Nome: ' Marina ', Sobrenome: 'Alves', 'E-mail': 'm@x.com', Telefone: '+55 (11) 98888-7777', CPF: '529.982.247-25', CEP: '38610-016', 'Endereço': 'Rua São João', Número: '10', UF: 'mg' }))!;
  assert.deepEqual({ ...b }, { name: 'Marina Alves', company: '', email: 'm@x.com', phone: '11988887777', document: '52998224725', zip: '38610016', street: 'Rua São João', number: '10', complement: '', district: '', city: '', state: 'MG' });
});

test('não aproveita número pela metade nem UF que não existe', () => {
  const b = readBuyer(Object.entries({ nome: 'Ana', cpf: '123', cep: '386100169', uf: 'XX', telefone: '1199999888877766', empresa: 'Sem CNPJ' }))!;
  assert.deepEqual([b.document, b.zip, b.state, b.phone, b.company], ['', '', '', '', '']);
  assert.equal(readBuyer(Object.entries({ cor: 'preto' })), null);
});

test('o cookie volta igual, com acento, e cookie mexido é ignorado', () => {
  const buyer = readBuyer(Object.entries({ nome: 'João Ávila', cidade: 'Unaí', cnpj: '11222333000181', empresa: 'Ávila LTDA' }))!;
  assert.deepEqual(unpackHandoff(packHandoff(buyer, 5)), { at: 5, buyer });
  for (const bad of [undefined, '', 'x', '%%%', btoa('{"at":1}'), btoa('{"at":"1","b":{"name":"A"}}')]) assert.equal(unpackHandoff(bad), null);
});

test('o pedido da loja abre o checkout sem dado pessoal no endereço', async () => {
  const r = await post({ nome: 'Marina', cpf: '52998224725' }, '?cor=terracota&qtd=2&utm_source=ig&cpf=52998224725&E-mail=a@b.co');
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), '/l/lnk_abc?cor=terracota&qtd=2&utm_source=ig');
  const cookie = r.headers.get('set-cookie')!;
  assert.match(cookie, /^ath_comprador=[\w-]+; Max-Age=1800; Path=\/l\/lnk_abc; HttpOnly; SameSite=Lax/);
  assert.equal(unpackHandoff(cookie.split(';')[0].split('=')[1])!.buyer.document, '52998224725');
});

test('sem dados, o checkout abre normal e esquece a visita anterior', async () => {
  assert.match((await post({ cor: 'preto' })).headers.get('set-cookie')!, /^ath_comprador=; Max-Age=0/);
  const big = await post({ nome: 'a'.repeat(20_000) });
  assert.equal(big.status, 303);
  const g = await GET(new Request('https://checkout/l/lnk_abc/pedido?nome=Ana&cor=preto'), params);
  assert.equal(g.headers.get('location'), '/l/lnk_abc?cor=preto');
  assert.equal(publicQuery(new URLSearchParams('nome=Ana')), '');
});

test('CPF, CNPJ e celular aparecem com parte dos números escondida', () => {
  assert.equal(hideDocument('529.982.247-25'), '***.982.247-**');
  assert.equal(hideDocument('11222333000181'), '**.222.333/****-81');
  assert.equal(hidePhone('61999990000'), '(61) *****-0000');
  assert.equal(hidePhone('6133334444'), '(61) ****-4444');
  assert.equal(hidePhone('619'), '');
});
