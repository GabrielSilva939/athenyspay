import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findRoute, type Point } from '../../src/components/checkout/film/geo';

const road = (line: Point[], kind = 'minor', oneway = 0) => ({ kind, line, oneway });
const length = (line: Point[]) => line.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - line[i][0], p[1] - line[i][1]), 0);

test('rota segue ruas que só se cruzam no meio, sem ponto em comum', () => {
  const r = findRoute([road([[-60, 0], [300, 0]]), road([[200, -500], [200, 400]], 'primary')]);
  assert.ok(r);
  assert.deepEqual(r[r.length - 1], [0, 0]);
  assert.ok(r.some((p) => Math.hypot(p[0] - 200, p[1]) < 2), 'passa pelo cruzamento');
  assert.ok(length(r) > 90);
});

test('rota não atravessa ruas sem ligação', () => {
  const r = findRoute([road([[-150, 0], [150, 0]]), road([[-500, 80], [500, 80]], 'primary')]);
  assert.ok(r);
  assert.ok(r.every((p) => p[1] === 0));
});

test('rota liga a rua cortada na divisa de dois blocos do mapa', () => {
  const r = findRoute([road([[-10, 0], [102, 0]]), road([[98, 0], [420, 0]])]);
  assert.ok(r);
  assert.ok(length(r) > 380);
});

test('rota não é inventada quando não há rua perto do endereço', () => {
  assert.equal(findRoute([road([[600, 600], [900, 600]])]), null);
  assert.equal(findRoute([]), null);
});
