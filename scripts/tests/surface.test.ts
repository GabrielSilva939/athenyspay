import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routeDecision } from '../../src/lib/surface';

const ADMIN = 'admin.chacalpay.test';

test('sem ADMIN_HOST nada muda (desenvolvimento local)', () => {
  assert.deepEqual(routeDecision('localhost:3000', '/login/hub', undefined), { action: 'next' });
});

test('host do admin: raiz vai para /admin e rotas de admin passam', () => {
  assert.deepEqual(routeDecision(ADMIN, '/', ADMIN), { action: 'redirect', to: '/login/hub' });
  assert.deepEqual(routeDecision(ADMIN, '/login/hub/sellers', ADMIN), { action: 'next' });
  assert.deepEqual(routeDecision(`${ADMIN}:443`, '/login/hub', ADMIN), { action: 'next' });
  assert.deepEqual(routeDecision(ADMIN.toUpperCase(), '/login/hub', ADMIN), { action: 'next' });
});

test('host do admin: páginas do lojista redirecionam para o painel', () => {
  assert.deepEqual(routeDecision(ADMIN, '/dashboard', ADMIN), { action: 'redirect', to: '/login/hub' });
  assert.deepEqual(routeDecision(ADMIN, '/login', ADMIN), { action: 'redirect', to: '/login/hub' });
});

test('host do admin: API e arquivos estáticos continuam acessíveis', () => {
  assert.deepEqual(routeDecision(ADMIN, '/api/cron/maintenance', ADMIN), { action: 'next' });
  assert.deepEqual(routeDecision(ADMIN, '/logo.png', ADMIN), { action: 'next' });
  assert.deepEqual(routeDecision(ADMIN, '/_next/static/x.js', ADMIN), { action: 'next' });
});

test('host do lojista: /admin é 404 e o resto segue normal', () => {
  assert.deepEqual(routeDecision('chacalpay.vercel.app', '/login/hub', ADMIN), { action: 'notFound' });
  assert.deepEqual(routeDecision('chacalpay.vercel.app', '/login/hub/entrar', ADMIN), { action: 'notFound' });
  assert.deepEqual(routeDecision('chacalpay.vercel.app', '/administrador', ADMIN), { action: 'next' });
  assert.deepEqual(routeDecision('chacalpay.vercel.app', '/dashboard', ADMIN), { action: 'next' });
});
