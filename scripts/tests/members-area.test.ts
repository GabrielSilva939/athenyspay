import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'athenys-membros-')), 'membros.db');
process.env.PIX_KEY = 'athenys@teste.com.br';
for (const k of ['RESEND_API_KEY', 'EMAIL_FROM', 'SMTP_USER', 'SMTP_PASS']) delete process.env[k];

let d: any;
let store: any;
let other: any;
const actor = 'usr_admin_m';
type Mail = { to: string; subject: string; html: string; text: string; fromName?: string; replyTo?: string };
let mails: Mail[] = [];
const send = async (m: Mail) => (mails.push(m), { ok: true as const });
const failSend = async () => ({ ok: false as const, error: 'EAUTH' });

const one = (sql: string, params: unknown[] = []) => d.db.db().first(sql, params);
const run = (sql: string, params: unknown[] = []) => d.db.db().run(sql, params);

async function product(delivery: string, extra: Record<string, string> = {}, merchant = store) {
  const p = await d.products.createProduct(merchant.id, { kind: delivery === 'physical' ? 'physical' : 'digital', name: 'Curso Athenys', price: '97,00', ...extra }, actor);
  await d.shell.saveProductSettings(merchant.id, p.id, { delivery, support_email: 'suporte@loja.com.br' }, actor);
  return p;
}
async function sale(p: any, email: string | null = 'ana@cliente.com.br', merchant = store) {
  const { payment } = await d.payments.createPayment(merchant, { amountCents: 9700, customerName: 'Ana Souza', customerEmail: email, paymentLinkId: p.link_id, description: p.name, actor: { type: 'public' } });
  assert.equal(await d.payments.markPaid(payment.id, 'simulation'), true);
  return one('SELECT * FROM payments WHERE id = ?', [payment.id]);
}
const enrollment = (p: any, email: string) => one('SELECT e.* FROM enrollments e JOIN students s ON s.id = e.student_id WHERE e.product_id = ? AND s.email = ?', [p.id, email]);
const linkIn = (m: Mail) => decodeURIComponent(m.text.match(/entrar\?t=([^\s]+)/)![1]);

before(async () => {
  d = {
    db: require('../../src/lib/db'),
    users: require('../../src/lib/domain/users'),
    payments: require('../../src/lib/domain/payments'),
    products: require('../../src/lib/domain/products'),
    shell: require('../../src/lib/domain/product-shell'),
    area: require('../../src/lib/domain/area'),
    students: require('../../src/lib/domain/students'),
    delivery: require('../../src/lib/domain/delivery'),
    mail: require('../../src/lib/domain/notifications'),
    email: require('../../src/lib/email'),
    video: require('../../src/lib/lesson-video'),
    timeline: require('../../src/lib/domain/timeline'),
  };
  await d.db.migrate();
  await run("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, 'adm@m.test', 'Adm', 'x', 'admin', '2026-01-01')", [actor]);
  const ids = [];
  for (const [name, email] of [['Loja Aulas', 'aulas@athenys.test'], ['Outra Loja', 'outra@athenys.test']]) ids.push((await d.users.registerMerchant({ name, email, password: 'senha12345' })).merchantId);
  await run("UPDATE merchants SET status = 'approved'");
  store = await d.users.getMerchantById(ids[0]);
  other = await d.users.getMerchantById(ids[1]);
});
beforeEach(async () => {
  mails = [];
  await run("UPDATE email_outbox SET status = 'sent' WHERE status = 'queued'");
});

test('link de acesso: vai por e-mail assim que o Pix é pago, mesmo com o recibo desligado', async () => {
  await d.mail.saveNotificationSettings(store.id, false, false);
  const p = await product('email', { accessUrl: 'https://drive.google.com/abc', accessNote: 'Senha: atenas' });
  const pay = await sale(p);
  const [queued] = await d.mail.listPaymentEmails(store.id, pay.id);
  assert.deepEqual([queued.kind, queued.to_email, queued.status], ['access_granted', 'ana@cliente.com.br', 'queued']);
  assert.deepEqual(await d.mail.processOutbox(50, send), { sent: 1, failed: 0 });
  assert.equal(mails.length, 1);
  assert.match(mails[0].html, /href="https:\/\/drive\.google\.com\/abc"/);
  assert.match(mails[0].text, /Senha: atenas/);
  assert.deepEqual([mails[0].fromName, mails[0].replyTo], ['Loja Aulas', 'suporte@loja.com.br']);
  await d.mail.saveNotificationSettings(store.id, true, false);
});

test('com entrega digital sai um e-mail só; sem nada para entregar, sai o recibo', async () => {
  const kinds = async (pay: any) => (await d.mail.listPaymentEmails(store.id, pay.id)).map((e: any) => e.kind);
  assert.deepEqual(await kinds(await sale(await product('email', { accessUrl: 'https://a.com' }))), ['access_granted']);
  assert.deepEqual(await kinds(await sale(await product('email'))), ['payment_paid']);
  assert.deepEqual(await kinds(await sale(await product('physical'))), ['payment_paid']);
  assert.deepEqual(await kinds(await sale(await product('members'), null)), []);
});

test('fila: dois processos ao mesmo tempo mandam um só; falha espera antes de tentar de novo', async () => {
  const p = await product('email', { accessUrl: 'https://a.com' });
  await sale(p);
  await Promise.all([d.mail.processOutbox(50, send), d.mail.processOutbox(50, send)]);
  assert.equal(mails.length, 1);

  const pay = await sale(p);
  assert.deepEqual(await d.mail.processOutbox(50, failSend), { sent: 0, failed: 1 });
  assert.deepEqual(await d.mail.processOutbox(50, send), { sent: 0, failed: 0 });
  await run("UPDATE email_claims SET until = '2020-01-01'");
  assert.deepEqual(await d.mail.processOutbox(50, send), { sent: 1, failed: 0 });
  assert.equal((await d.mail.listPaymentEmails(store.id, pay.id))[0].status, 'sent');
});

test('área de membros: a compra cria o aluno e o link do e-mail entra uma vez só', async () => {
  const p = await product('members');
  assert.equal((await d.shell.getProductSettings(p.id, p.kind)).delivery, 'members');
  const pay = await sale(p, 'Bia@Cliente.com.br');
  assert.equal((await enrollment(p, 'bia@cliente.com.br')).status, 'active');
  const row = await one("SELECT body_html, body_text FROM email_outbox WHERE payment_id = ?", [pay.id]);
  assert.ok(!/entrar\?t=/.test(row.body_html + row.body_text), 'a fila não guarda link que entra na conta');
  await d.mail.processOutbox(50, send);
  assert.ok(!/\{\{/.test(mails[0].html + mails[0].text));
  const token = linkIn(mails[0]);
  assert.equal(await d.students.checkLoginToken(token), true);
  assert.equal((await d.students.loginWithToken(token)).productId, p.id);
  await assert.rejects(d.students.loginWithToken(token), /já foi usado/);
  assert.equal((await one('SELECT COUNT(*) AS n FROM student_tokens WHERE id = ?', [token])).n, 0, 'só o hash é guardado');
});

test('código: aceita o certo, trava depois de 5 erros e limita os pedidos', async () => {
  const s = await d.students.upsertStudent('codigo@cliente.com.br', 'Caio Lima');
  assert.deepEqual(await d.students.requestLogin('ninguem@cliente.com.br', send), { sent: false, reason: 'no_account' });
  const code = async () => { await d.students.requestLogin(s.email, send); return mails.at(-1)!.subject.slice(0, 6); };
  const good = await code();
  const bad = good === '000000' ? '111111' : '000000';
  assert.equal((await d.students.loginWithCode('CODIGO@cliente.com.br', good)).studentId, s.id);
  await assert.rejects(d.students.loginWithCode(s.email, good), /Código inválido/);
  const next = await code();
  for (let i = 0; i < 5; i++) await assert.rejects(d.students.loginWithCode(s.email, bad === next ? '222222' : bad));
  await assert.rejects(d.students.loginWithCode(s.email, next), /Código inválido/);
  for (let i = 0; i < 3; i++) await code();
  assert.equal((await d.students.requestLogin(s.email, send)).reason, 'rate_limited');
});

test('a sessão aberta pelo pedido só enxerga o produto daquele pedido', async () => {
  const mine = await product('members');
  const theirs = await product('members', {}, other);
  await sale(mine, 'duda@cliente.com.br');
  await sale(theirs, 'duda@cliente.com.br', other);
  const s = await d.students.upsertStudent('duda@cliente.com.br', 'Duda');
  const scoped = await d.students.readStudentSession((await d.students.openStudentSession(s.id, mine.id)).token);
  const full = await d.students.readStudentSession((await d.students.openStudentSession(s.id, null)).token);
  assert.deepEqual((await d.students.listCourses(scoped)).map((c: any) => c.product_id), [mine.id]);
  assert.equal(await d.students.activeEnrollment(scoped, theirs.id), undefined);
  assert.equal((await d.students.listCourses(full)).length, 2);
  assert.equal(await d.students.readStudentSession('qualquer'), null);
});

test('reembolso tira o acesso, menos quando há outra compra paga', async () => {
  const p = await product('members');
  const first = await sale(p, 'eva@cliente.com.br');
  const second = await sale(p, 'eva@cliente.com.br');
  await d.payments.refundPayment(store, second.id, { type: 'merchant' });
  assert.deepEqual([(await enrollment(p, 'eva@cliente.com.br')).status, (await enrollment(p, 'eva@cliente.com.br')).payment_id], ['active', first.id]);
  await d.payments.refundPayment(store, first.id, { type: 'merchant' });
  assert.equal((await enrollment(p, 'eva@cliente.com.br')).status, 'refunded');
  const s = await d.students.readStudentSession((await d.students.openStudentSession((await enrollment(p, 'eva@cliente.com.br')).student_id, null)).token);
  assert.equal(await d.students.activeEnrollment(s, p.id), undefined);
});

test('reenviar com outro e-mail passa o acesso para o endereço certo', async () => {
  const p = await product('members');
  const pay = await sale(p, 'errado@cliente.com.br');
  await d.delivery.resendAccess(store, pay, 'certo@cliente.com.br', actor);
  assert.equal(await enrollment(p, 'errado@cliente.com.br'), undefined);
  assert.equal((await enrollment(p, 'certo@cliente.com.br')).status, 'active');
  const now = await one('SELECT * FROM payments WHERE id = ?', [pay.id]);
  assert.equal(now.customer_email, 'certo@cliente.com.br');
  await d.mail.processOutbox(50, send);
  assert.deepEqual(mails.map((m) => m.to), ['certo@cliente.com.br'], 'o e-mail do endereço errado não sai mais');
  assert.ok((await d.timeline.getPaymentTimeline(store.id, pay.id)).some((t: any) => t.title === 'E-mail de acesso: enviado'));

  await d.students.setEnrollmentStatus(store.id, (await enrollment(p, 'certo@cliente.com.br')).id, 'blocked');
  await assert.rejects(d.delivery.resendAccess(store, now, 'certo@cliente.com.br', actor), /bloqueado/);
  assert.equal(await d.students.enrollmentForPayment(p, now), null, 'a tela do pedido não reabre um bloqueio');
  await assert.rejects(d.delivery.resendAccess(store, { ...now, status: 'refunded' }, 'certo@cliente.com.br', actor), /venda paga/);
});

test('compradores de antes da área são liberados em lote', async () => {
  const p = await product('email', { accessUrl: 'https://a.com' });
  for (const n of [1, 2, 2]) await sale(p, `antigo${n}@cliente.com.br`);
  await d.shell.saveProductSettings(store.id, p.id, { delivery: 'members' }, actor);
  assert.equal((await d.students.buyersWithoutAccess(p)).length, 2);
  assert.deepEqual(await d.delivery.releasePastBuyers(store, p, actor), { released: 2, left: 0 });
  assert.equal((await d.students.listStudents(p.id)).total, 2);
  // Trocar de canal e voltar mantém os alunos.
  await d.shell.saveProductSettings(store.id, p.id, { delivery: 'email' }, actor);
  assert.equal((await d.shell.getProductSettings(p.id)).delivery, 'email');
  await d.shell.saveProductSettings(store.id, p.id, { delivery: 'members' }, actor);
  assert.equal((await d.students.listStudents(p.id)).total, 2);
});

test('conteúdo: ordem, rascunho, prazo, progresso e exclusão', async () => {
  const { area, students } = d;
  const p = await product('members');
  const m1 = await area.createModule(store.id, p.id, 'Boas-vindas', actor);
  const m2 = await area.createModule(store.id, p.id, 'Vendas', actor);
  const [a, b] = [await area.createLesson(store.id, p.id, m1, 'Aula A', actor), await area.createLesson(store.id, p.id, m1, 'Aula B', actor)];
  const base = { body: '', releaseDays: '', published: true, moduleId: m1 };
  await assert.rejects(area.updateLesson(store.id, p.id, a, { ...base, title: 'Aula A', videoUrl: 'https://site.com/video' }, actor), /Não reconheci/);
  await area.updateLesson(store.id, p.id, a, { ...base, title: 'Aula A', videoUrl: 'https://youtu.be/dQw4w9WgXcQ' }, actor);
  assert.deepEqual((await area.getContent(p.id, true)).map((m: any) => m.lessons.length), [1], 'rascunho e módulo vazio não aparecem para o aluno');
  await area.moveItem(store.id, p.id, 'lesson', b, 'up');
  await area.moveItem(store.id, p.id, 'lesson', b, 'up');
  await area.moveItem(store.id, p.id, 'module', m2, 'up');
  const all = await area.getContent(p.id);
  assert.deepEqual([all.map((m: any) => m.id), all[1].lessons.map((l: any) => l.id)], [[m2, m1], [b, a]]);

  await sale(p, 'fabi@cliente.com.br');
  const e = await enrollment(p, 'fabi@cliente.com.br');
  await students.markSeen(e.student_id, p.id, a);
  await students.setDone(e.student_id, p.id, a, true);
  await students.markSeen(e.student_id, p.id, a);
  assert.equal((await students.getProgress(e.student_id, p.id)).get(a).done, true);
  assert.equal((await students.listStudents(p.id)).rows[0].done, 1);
  assert.ok(students.releaseDate(e.created_at, 7));
  assert.equal(students.releaseDate('2026-01-01T00:00:00.000Z', 7), null);

  await assert.rejects(area.deleteModule(store.id, p.id, m1, actor), /ainda tem aulas/);
  await area.deleteLesson(store.id, p.id, a, actor);
  await area.deleteLesson(store.id, p.id, b, actor);
  await area.deleteModule(store.id, p.id, m1, actor);
  assert.equal((await area.getContent(p.id)).length, 1);
});

test('materiais: guarda o arquivo inteiro e recusa tipo e link errados', async () => {
  const { area } = d;
  const p = await product('members');
  const l = await area.createLesson(store.id, p.id, await area.createModule(store.id, p.id, 'Módulo', actor), 'Aula', actor);
  const bytes = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(1_000_000, 7)]);
  const id = await area.addMaterial(store.id, p.id, l, { title: '', file: { name: 'Apostila ção.pdf', bytes } }, actor);
  const file = await area.getMaterialFile(id);
  assert.deepEqual([file.filename, file.chunks], ['Apostila ção.pdf', 3]);
  assert.ok((await area.readMaterialBytes(file)).equals(bytes));
  await assert.rejects(area.addMaterial(store.id, p.id, l, { title: 'x', file: { name: 'a.pdf', bytes: Buffer.from('<script>') } }, actor), /Formato não aceito/);
  await assert.rejects(area.addMaterial(store.id, p.id, l, { title: 'x', file: { name: 'a.pdf', bytes: Buffer.alloc(area.MAX_FILE_BYTES + 1) } }, actor), /3 MB/);
  await assert.rejects(area.addMaterial(store.id, p.id, l, { title: 'x', url: 'javascript:alert(1)' }, actor), /http/);
  await area.deleteMaterial(store.id, p.id, id);
  assert.equal((await one('SELECT COUNT(*) AS n FROM area_file_chunks WHERE material_id = ?', [id])).n, 0);
});

test('outra loja não mexe na área nem nos alunos', async () => {
  const { area, students, delivery } = d;
  const p = await product('members');
  const m = await area.createModule(store.id, p.id, 'Módulo', actor);
  const l = await area.createLesson(store.id, p.id, m, 'Aula', actor);
  await sale(p, 'gil@cliente.com.br');
  const e = await enrollment(p, 'gil@cliente.com.br');
  for (const attempt of [
    () => area.createModule(other.id, p.id, 'Invasão', actor),
    () => area.updateModule(other.id, p.id, m, { title: 'Invasão' }),
    () => area.deleteLesson(other.id, p.id, l, actor),
    () => area.moveItem(other.id, p.id, 'lesson', l, 'up'),
    () => area.addMaterial(other.id, p.id, l, { title: 'x', url: 'https://a.com' }, actor),
    () => area.saveAppearance(other.id, p.id, { title: 'x', description: '', accent: '' }, actor),
    () => students.setEnrollmentStatus(other.id, e.id, 'blocked'),
    () => delivery.resendInvite(other, p, e.id),
  ]) await assert.rejects(attempt, /não encontrad/);
  // Aula de outro produto da mesma loja também não entra pelo endereço errado.
  const p2 = await product('members');
  await assert.rejects(area.updateModule(store.id, p2.id, m, { title: 'Troca' }), /não encontrado/);
  assert.equal(await area.getLesson(p2.id, l), undefined);
});

test('vídeo e remetente: só players conhecidos e nome sem quebra de cabeçalho', () => {
  const { lessonVideo } = d.video;
  assert.equal(lessonVideo('https://vimeo.com/123456789/abc123def0').src, 'https://player.vimeo.com/video/123456789?h=abc123def0');
  assert.equal(lessonVideo('https://drive.google.com/file/d/1AbCdEfGhIjK/view?usp=sharing').src, 'https://drive.google.com/file/d/1AbCdEfGhIjK/preview');
  assert.equal(lessonVideo('https://player-vz-1a2b-3c.tv.pandavideo.com.br/embed/?v=99').type, 'iframe');
  assert.equal(lessonVideo('https://pandavideo.com.br.golpe.com/embed/?v=99'), null);
  assert.equal(lessonVideo('javascript:alert(1)'), null);
  assert.deepEqual(d.email.senderFor('Athenys Pay <a@b.com>', 'Loja\r\nBcc: x@y.com'), { name: 'Loja Bcc x y.com', address: 'a@b.com' });
  assert.deepEqual(d.email.senderFor('a@b.com'), { name: 'Athenys Pay', address: 'a@b.com' });
});
