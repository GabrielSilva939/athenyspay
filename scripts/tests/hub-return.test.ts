import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hubReturn, returnQuery } from '../../src/lib/hub-return';

test('volta para a página do painel em que a pessoa estava', () => {
  assert.equal(hubReturn('/login/hub/sellers'), '/login/hub/sellers');
  assert.equal(hubReturn('/login/hub/sellers/mch_45e5275312ff'), '/login/hub/sellers/mch_45e5275312ff');
  assert.equal(returnQuery('/login/hub/saques'), '?volta=%2Flogin%2Fhub%2Fsaques');
  assert.equal(returnQuery('/login/hub'), '');
});

test('não aceita outro site, outra área nem as próprias telas de entrada', () => {
  for (const bad of [undefined, '', 'https://site.com', '//site.com', '/dashboard', '/login/hub/../../x', '/login/hub//site.com', '/login/hub/sellers?x=1', '/login/hub/sellers\\x',
    '/login/hub/entrar', '/login/hub/codigo', '/login/hub/convite', '/login/hub/sessao', '/login/hubx/sellers']) assert.equal(hubReturn(bad), '/login/hub', String(bad));
});
