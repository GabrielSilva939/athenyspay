import assert from 'node:assert/strict';
import { test } from 'node:test';
import { leavesPagesOld, markStale, readyHref, takeStale } from '../../src/lib/panel-cache';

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

test('só deixa pronta página do painel, e nunca a que mostra segredo quando ela está aberta', () => {
  const here = { origin: 'https://a.test', pathname: '/dashboard/webhooks', search: '' };
  const link = (href: string, over = {}) => ({ href: new URL(href, here.origin).href, target: '', hasAttribute: () => false, ...over });
  assert.equal(readyHref(link('/dashboard/links?aba=todos'), here), '/dashboard/links?aba=todos');
  assert.equal(readyHref(link('/login/hub/sellers/m1'), here), '/login/hub/sellers/m1');
  assert.equal(readyHref(link('/dashboard/webhooks?status=failed'), here), null);
  assert.equal(readyHref(link('/dashboard/cobrancas/exportar?de=1'), here), null);
  assert.equal(readyHref(link('/dashboard/links', { target: '_blank' }), here), null);
  assert.equal(readyHref(link('/l/abc'), here), null);
  assert.equal(readyHref(link('https://outro.test/dashboard'), here), null);
  assert.equal(readyHref(link('/dashboardx'), here), null);
});
