import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'athenys-kyc-link-')), 'kyc.db');
process.env.PIX_KEY = 'chacalpay@teste.com.br';
process.env.APP_URL = 'https://loja.teste';

// A rota usa o módulo de sessão, que só existe no servidor do Next. Nestes testes ela é usada só pelo link.
const guard = require.resolve('server-only');
require.cache[guard] = { id: guard, filename: guard, loaded: true, exports: {} } as any;

let d: any;
let merchant: any;
let userId = '';
const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(120_000, 0x20)]);
const tokenOf = (url: string) => url.split('/').pop()!;
const fresh = () => d.db.db().first('SELECT * FROM merchants WHERE id = ?', [merchant.id]);
const setStatus = (s: string) => d.db.db().run('UPDATE merchants SET status = ? WHERE id = ?', [s, merchant.id]);
const send = async (token: string, kind = 'doc_frente', bytes = jpg) => {
  const fd = new FormData();
  fd.set('token', token);
  fd.set('kind', kind);
  fd.set('file', new File([new Uint8Array(bytes)], 'foto.jpg', { type: 'image/jpeg' }));
  const r: Response = await d.route.POST(new Request('https://loja.teste/api/internal/kyc', { method: 'POST', body: fd }));
  return { status: r.status, json: await r.json() };
};

before(async () => {
  d = {
    db: require('../../src/lib/db'),
    users: require('../../src/lib/domain/users'),
    kyc: require('../../src/lib/domain/kyc'),
    link: require('../../src/lib/domain/kyc-link'),
    photo: require('../../src/lib/photo'),
    route: require('../../src/app/api/internal/kyc/route'),
  };
  await d.db.migrate();
  const r = await d.users.registerMerchant({ name: 'Loja Foto', email: 'foto@t.test', password: 'senha12345', personType: 'pf', document: '52998224725', legalName: 'Rita Lima', responsibleName: 'Rita Lima', phone: '31999990000' });
  merchant = await d.db.db().first('SELECT * FROM merchants WHERE id = ?', [r.merchantId]);
  userId = merchant.user_id;
});

test('o link do QR Code guarda só o hash, vence e cai quando outro é gerado', async () => {
  const a = await d.link.createKycLink(merchant, userId);
  const token = tokenOf(a.url);
  assert.match(a.url, /^https:\/\/loja\.teste\/documentos\/[\w-]{43}$/);
  assert.doesNotMatch(JSON.stringify(await d.db.db().all('SELECT * FROM kyc_links')), new RegExp(token));
  assert.equal((await d.link.openKycLink(token)).merchant.id, merchant.id);
  assert.equal(await d.link.openKycLink('x'), null);
  assert.equal(await d.link.openKycLink('A'.repeat(43)), null);

  const b = tokenOf((await d.link.createKycLink(merchant, userId)).url);
  assert.equal(await d.link.openKycLink(token), null, 'o anterior deixa de valer');
  await d.db.db().run("UPDATE kyc_links SET expires_at = '2020-01-01T00:00:00.000Z' WHERE revoked_at IS NULL");
  assert.equal(await d.link.openKycLink(b), null, 'vencido');
});

test('pelo link dá para enviar as fotos, e a resposta traz só a situação de cada uma', async () => {
  const token = tokenOf((await d.link.createKycLink(merchant, userId)).url);
  assert.equal((await send('A'.repeat(43))).status, 401);
  assert.equal((await send(token, 'contrato_social')).status, 400, 'pessoa física não tem contrato social');
  assert.equal((await send(token, 'doc_frente', Buffer.from('<html>'))).status, 415);
  const ok = await send(token);
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.json, { items: [{ kind: 'doc_frente', state: 'pending' }, { kind: 'doc_verso', state: 'missing' }, { kind: 'selfie_documento', state: 'missing' }] });
  const [item] = await d.kyc.getKycItems(merchant);
  assert.ok((await d.kyc.readKycFile(item.file.id)).bytes.equals(jpg), 'as partes gravadas juntas voltam na ordem certa');
  const log = await d.db.db().first("SELECT details FROM audit_logs WHERE action = 'kyc.uploaded' ORDER BY created_at DESC");
  assert.match(log.details, /celular/);
});

test('cadastro em análise, aprovado ou suspenso trava o link e o envio', async () => {
  const token = tokenOf((await d.link.createKycLink(merchant, userId)).url);
  for (const s of ['under_review', 'approved', 'suspended']) {
    await setStatus(s);
    assert.equal(await d.link.openKycLink(token), null, s);
    assert.equal((await send(token)).status, 401, s);
    await assert.rejects(d.link.createKycLink(await fresh(), userId), /travados/);
    await assert.rejects(d.kyc.submitKycFile(await fresh(), 'doc_frente', 'a.jpg', jpg, userId), /travados/);
  }
  await setStatus('rejected');
  assert.ok(await d.link.openKycLink(token), 'reprovado pode refazer');
});

test('quem perdeu o acesso à loja não usa mais o link', async () => {
  const other = await d.users.registerMerchant({ name: 'Outra', email: 'outra@t.test', password: 'senha12345' });
  const user = (await d.db.db().first('SELECT user_id FROM merchants WHERE id = ?', [other.merchantId])).user_id;
  const token = tokenOf((await d.link.createKycLink(await fresh(), user)).url);
  assert.equal(await d.link.openKycLink(token), null);
});

test('documento aprovado não é trocado, e há limite de envios e de QR Codes', async () => {
  const token = tokenOf((await d.link.createKycLink(await fresh(), userId)).url);
  await d.db.db().run("UPDATE kyc_files SET status = 'approved' WHERE merchant_id = ?", [merchant.id]);
  assert.match((await send(token)).json.error, /já foi aprovado/);
  const small = jpg.subarray(0, 100);
  const sent = (await d.db.db().first('SELECT COUNT(*) AS n FROM kyc_files WHERE merchant_id = ?', [merchant.id])).n;
  for (let i = sent; i < d.kyc.KYC_UPLOADS_PER_DAY; i++) assert.equal((await send(token, 'doc_verso', small)).status, 200);
  assert.equal((await send(token, 'doc_verso', small)).status, 429);
  await assert.rejects(async () => { for (let i = 0; i < 12; i++) await d.link.createKycLink(await fresh(), userId); }, /Muitos QR Codes/);
});

test('foto: recorte segue a moldura, e o aviso separa nítida de tremida e escura', () => {
  const { cropToFrame, measureGray, issuesOf } = d.photo;
  // Vídeo 1920x1080 cobrindo uma tela em pé de 390x844: sobra dos lados, a altura aparece inteira.
  const box = { x: 0, y: 0, w: 390, h: 844 };
  const all = cropToFrame({ w: 1920, h: 1080 }, box, box, 0);
  assert.deepEqual([Math.round(all.x), Math.round(all.w), Math.round(all.h)], [710, 499, 1080]);
  const c = cropToFrame({ w: 1080, h: 1920 }, box, { x: 20, y: 260, w: 350, h: 240 }, 0.06);
  assert.ok(c.x >= 0 && c.x + c.w <= 1080 && Math.abs(c.w / c.h - (350 + 40) / (240 + 42)) < 0.05);

  const w = 200, h = 120;
  const text = Array.from({ length: w * h }, (_, i) => ((Math.floor((i % w) / 4) * 7919 + Math.floor(i / w / 6) * 104729) % 5 < 2 ? 40 : 215));
  const blur = text.map((_, i) => 128 + 80 * Math.sin((i % w) / 14) * Math.cos(Math.floor(i / w) / 14)); // só manchas largas, sem borda
  assert.deepEqual(issuesOf(measureGray(text, w, h), 1200), []);
  assert.ok(issuesOf(measureGray(blur, w, h), 1200).includes('tremida'));
  assert.ok(issuesOf(measureGray(text.map((v) => v / 6), w, h), 1200).includes('escura'));
  assert.deepEqual(issuesOf(measureGray(text, w, h), 400), ['pequena']);
});
