import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weekOfSales } from '../../src/lib/domain/payments';
import { niceTop, smoothPath } from '../../src/components/week-chart';

// Quarta-feira, 30/12/2026, 13:00 em Brasília.
const now = Date.parse('2026-12-30T16:00:00Z');

test('soma por dia de Brasília e compara com a semana anterior até a mesma hora', () => {
  const days = weekOfSales(
    [
      { paid_at: '2026-12-30T15:00:00Z', amount_cents: 1000 },
      { paid_at: '2026-12-30T02:30:00Z', amount_cents: 500 }, // 23:30 do dia 29
      { paid_at: '2026-12-29T12:00:00Z', amount_cents: 700 },
      { paid_at: '2026-12-23T15:00:00Z', amount_cents: 300 }, // semana passada, antes das 13h
      { paid_at: '2026-12-23T20:00:00Z', amount_cents: 9000 }, // semana passada, depois das 13h
      { paid_at: '2026-12-16T18:00:00Z', amount_cents: 8000 }, // antes dos 14 dias
    ],
    now,
  );
  assert.equal(days.length, 7);
  assert.deepEqual(days.map((d) => d.label), ['24/12', '25/12', '26/12', '27/12', '28/12', '29/12', '30/12']);
  assert.deepEqual([days[6].weekday, days[6].cents, days[6].count, days[6].prevCents], ['quarta', 1000, 1, 300]);
  assert.deepEqual([days[5].cents, days[5].count, days[5].prevCents], [1200, 2, 0]);
});

test('topo do eixo é redondo e nunca fica abaixo do maior valor', () => {
  assert.deepEqual([0, 1, 58_214, 100_000, 100_001, 410_000].map(niceTop), [10_000, 1, 100_000, 100_000, 200_000, 500_000]);
});

test('a curva não passa do menor nem do maior valor', () => {
  const ys = [...smoothPath([[0, 100], [1, 100], [2, 5], [3, 100], [4, 60], [5, 61], [6, 100]]).matchAll(/,(-?[\d.]+)/g)].map((m) => Number(m[1]));
  assert.ok(Math.min(...ys) >= 5 && Math.max(...ys) <= 100);
});
