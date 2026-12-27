import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findRoute, project } from '../../src/components/checkout/film/route';
import { findCity } from '../../src/lib/domain/cities';

const at = (city: string, uf: string) => {
  const c = findCity(city, uf);
  assert.ok(c, `${city}, ${uf} está na lista`);
  return project(c.lat, c.lng);
};
const length = (line: [number, number][]) => line.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - line[i][0], p[1] - line[i][1]), 0);

test('cidade: acha sem acento e em minúsculas, só na UF certa', () => {
  assert.equal(findCity('unai', 'mg')?.city, 'Unaí');
  assert.equal(findCity('Unaí', 'SP'), null);
  assert.equal(findCity('', 'MG'), null);
  assert.equal(findCity(null, null), null);
  assert.equal(findCity('Bom Jesus', 'XX'), null);
});

test('rota: sai da loja, chega à cidade do comprador e não dá voltas', () => {
  for (const [a, b] of [[['São Paulo', 'SP'], ['Unaí', 'MG']], [['Porto Alegre', 'RS'], ['Manaus', 'AM']], [['Fortaleza', 'CE'], ['Curitiba', 'PR']], [['São Paulo', 'SP'], ['Campinas', 'SP']]]) {
    const [from, to] = [at(a[0], a[1]), at(b[0], b[1])];
    const line = findRoute(from, to);
    assert.deepEqual(line[0], from);
    assert.deepEqual(line.at(-1), to);
    assert.ok(length(line) < 2 * Math.hypot(to[0] - from[0], to[1] - from[1]) + 10, `${a} até ${b}`);
  }
});
