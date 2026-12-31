import assert from 'node:assert/strict';
import { test } from 'node:test';
import { leavesPagesOld, markStale, takeStale } from '../../src/lib/panel-cache';

const res = (headers: Record<string, string> = {}) => ({ headers: new Headers(headers) });
const action = { method: 'POST', headers: { 'Next-Action': 'x' } };

test('ação que grava sem redirecionar nem revalidar deixa as páginas guardadas velhas', () => {
  assert.equal(leavesPagesOld(action, res()), true);
  assert.equal(leavesPagesOld(action, res({ 'x-action-revalidated': '[[],0,0]' })), true);
  assert.equal(leavesPagesOld(action, res({ 'x-action-revalidated': '[[],0,1]' })), false);
  assert.equal(leavesPagesOld(action, res({ 'x-action-redirect': '/dashboard/links;push' })), false);
  assert.equal(leavesPagesOld({ method: 'POST' }, res()), false, 'POST comum não é ação');
  assert.equal(leavesPagesOld(undefined, res()), false);
});

test('o aviso de página velha vale uma vez', () => {
  assert.equal(takeStale(), false);
  markStale();
  assert.equal(takeStale(), true);
  assert.equal(takeStale(), false);
});
