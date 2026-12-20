import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'athenys-layout-')), 'layout.db');
process.env.PIX_KEY = 'athenys@teste.com.br';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const L = require('../../src/lib/checkout-layout');

test('layout sempre tem exatamente uma linha de formulário', () => {
  const empty = L.sanitizeLayout({});
  assert.equal(empty.rows.filter((r: any) => r.kind === 'checkout').length, 1);
  const twice = L.sanitizeLayout({ rows: [{ kind: 'checkout' }, { kind: 'checkout' }] });
  assert.equal(twice.rows.length, 1);
});

test('componentes são limpos: só https, cores hex, limites e tipos conhecidos', () => {
  const l = L.sanitizeLayout({
    rows: [
      {
        id: 'r1',
        kind: 'row',
        cols: 2,
        cells: [
          [
            { id: 'a1', type: 'image', url: 'javascript:alert(1)' },
            { id: 'a2', type: 'image', url: 'http://x.com/a.png' },
            { id: 'a3', type: 'text', text: 'x'.repeat(900), color: 'red', bg: '#ABCDEF' },
            { id: 'a4', type: 'bogus' },
          ],
          [{ id: 'a5', type: 'timer', minutes: 999 }, { id: 'a6', type: 'testimonial', stars: 9, photo: 'https://img.test/p.jpg' }],
          [{ id: 'extra', type: 'text', text: 'coluna além do limite' }],
        ],
      },
      { kind: 'checkout' },
    ],
    theme: { mode: 'light', accent: 'url(evil)', bump: 'bolha', notifications: 1 },
  });
  const row = l.rows[0];
  assert.equal(row.cells.length, 2);
  const [c0, c1] = row.cells;
  assert.equal(c0.length, 3);
  assert.equal(c0[0].url, '');
  assert.equal(c0[1].url, '');
  assert.equal(c0[2].text.length, 600);
  assert.equal(c0[2].color, '');
  assert.equal(c0[2].bg, '#abcdef');
  assert.equal(c1[0].minutes, 15);
  assert.equal(c1[1].stars, 5);
  assert.equal(c1[1].photo, 'https://img.test/p.jpg');
  assert.equal(l.theme.mode, 'light');
  assert.equal(l.theme.accent, L.LIGHT_THEME.accent);
  assert.equal(l.theme.bump, 'bolha');
  assert.equal(l.theme.notifications, true);
});

test('parseLayout ignora JSON quebrado', () => {
  assert.equal(L.parseLayout('{nope'), null);
  assert.equal(L.parseLayout(null), null);
});

let d: any;
let ck: any;
let merchantId = '';
let linkId = '';
const actor = 'usr_layout';

before(async () => {
  d = {
    db: require('../../src/lib/db'),
    users: require('../../src/lib/domain/users'),
    merchants: require('../../src/lib/domain/merchants'),
  };
  ck = require('../../src/lib/domain/checkout');
  const pr = require('../../src/lib/domain/products');
  await d.db.migrate();
  const { merchantId: mid } = await d.users.registerMerchant({ name: 'Loja Layout', email: 'layout@athenys.test', password: 'senha12345' });
  merchantId = mid;
  await d.db.db().run(`INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('${actor}', 'adm@l.test', 'Adm', 'x', 'admin', '2026-01-01')`);
  await d.merchants.updateProfile(merchantId, { brandName: 'Loja Layout', legalName: 'Layout LTDA', document: '11222333000181', website: '', phone: '', withdrawalPixKey: 'layout@athenys.test' });
  await d.merchants.submitForReview(await d.users.getMerchantById(merchantId));
  await d.merchants.reviewMerchant(merchantId, 'approve', actor, '');
  const p = await pr.createProduct(merchantId, { kind: 'digital', name: 'Curso', price: '97' }, actor);
  linkId = p.link_id;
});

test('salvar layout grava, relê e bloqueia checkout de outra loja', async () => {
  assert.equal(await ck.getCheckoutLayout(linkId), null);
  await ck.saveCheckoutLayout(merchantId, linkId, { rows: [{ kind: 'row', cols: 1, cells: [[{ type: 'seal', kind: 'guarantee', title: 'Garantia' }]] }] }, actor);
  const saved = await ck.getCheckoutLayout(linkId);
  assert.equal(saved.rows.length, 2);
  assert.equal(saved.rows[0].cells[0][0].title, 'Garantia');
  assert.equal(saved.rows[1].kind, 'checkout');
  await assert.rejects(() => ck.saveCheckoutLayout('mer_outra', linkId, {}, actor), /não encontrado/);
});
