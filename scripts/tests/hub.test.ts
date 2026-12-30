import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'athenys-hub-')), 'hub.db');

import { migrate, db } from '../../src/lib/db';
import { allowedAdminIds, bootstrapRootAdmin, createAdmin, setAdminRestricted } from '../../src/lib/domain/admins';
import * as hub from '../../src/lib/domain/hub';
import { getHubTotals, getHubVolume, getQueues, latestNotices, listSellerFees, pendingWithdrawals } from '../../src/lib/domain/admin-metrics';
import { addLedgerEntry, getBalanceCents, requestWithdrawal, reviewWithdrawal } from '../../src/lib/domain/ledger';
import { blockMerchant, closeMerchant, reopenMerchant, unblockMerchant, updateMerchantFees } from '../../src/lib/domain/merchants';
import { setSetting } from '../../src/lib/domain/settings';
import { adminReply, adminTickets, merchantReply, openTicket, readTicket, setTicketClosed } from '../../src/lib/domain/support-tickets';
import { resolveTerms, setMethodTerms } from '../../src/lib/domain/terms';
import { loginUser, registerMerchant } from '../../src/lib/domain/users';
import { matchTotp, totpCode, totpStep } from '../../src/lib/totp';
import { randomToken, sha256 } from '../../src/lib/util';
import type { MerchantRow } from '../../src/lib/types';

const PASS = 'senha-do-dono-1';
const ctx = (over: Partial<hub.EntryContext> = {}): hub.EntryContext => ({ ip: '10.0.0.1', userAgent: 'Chrome/1 Windows', place: 'Curitiba, PR, BR', device: 'dev-1', ...over });
let rootId = '';
let secret = '';
let merchantId = '';
const merchant = async () => (await db().first<MerchantRow>('SELECT * FROM merchants WHERE id = ?', [merchantId]))!;
const count = async (sql: string, params: unknown[] = []) => Number((await db().first<{ n: number }>(sql, params))?.n);
/** Permite reutilizar o código do mesmo intervalo de 30 segundos dentro do teste. */
const freshCode = async () => { await db().run('UPDATE admin_totp SET last_step = 0'); return totpCode(secret); };

before(async () => {
  await migrate();
  rootId = await bootstrapRootAdmin('dono@athenys.test', 'Dono', PASS);
  merchantId = (await registerMerchant({ name: 'Loja Um', email: 'loja@um.test', password: 'senha12345' })).merchantId;
  await db().run(`UPDATE merchants SET status = 'approved', legal_name = 'Loja Um', document = '52998224725' WHERE id = ?`, [merchantId]);
});

test('código segue o RFC 6238 e aceita só o intervalo vizinho', () => {
  const rfc = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  assert.equal(totpCode(rfc, 1), '287082');
  assert.equal(totpCode(rfc, Math.floor(1111111109 / 30)), '081804');
  assert.equal(matchTotp(rfc, '287082', 59_000), 1);
  assert.equal(matchTotp(rfc, '287082', 200_000), null);
  assert.equal(matchTotp(rfc, 'abcdef'), null);
});

test('primeira entrada liga o celular, dá códigos reserva e a senha sozinha não abre sessão', async () => {
  const { token } = await hub.startHubLogin('DONO@athenys.test ', PASS, ctx());
  const c = await hub.readChallenge(token);
  assert.equal(c?.ready, false);
  secret = await hub.setupSecret(rootId);
  assert.equal(await hub.setupSecret(rootId), secret, 'recarregar a tela não troca a chave');
  assert.equal(await count('SELECT COUNT(*) AS n FROM admin_sessions'), 0);
  await assert.rejects(hub.finishHubLogin(token, '000000', ctx()), /Código incorreto/);
  const done = await hub.finishHubLogin(token, totpCode(secret), ctx());
  assert.equal(done.backupCodes?.length, 8);
  await assert.rejects(hub.finishHubLogin(token, totpCode(secret), ctx()), /tempo acabou/, 'a etapa vale uma vez');
  await assert.rejects(hub.setupSecret(rootId), /já está ligado/, 'a chave não aparece de novo');

  const again = await hub.startHubLogin('dono@athenys.test', PASS, ctx());
  await assert.rejects(hub.finishHubLogin(again.token, totpCode(secret), ctx()), /já usado/, 'o mesmo código não vale duas vezes');
  const backup = done.backupCodes![0].toLowerCase();
  assert.equal((await hub.finishHubLogin(again.token, backup, ctx({ device: 'dev-2' }))).backupCodes, null);
  assert.equal(await hub.backupCodesLeft(rootId), 7);
  const third = await hub.startHubLogin('dono@athenys.test', PASS, ctx());
  await assert.rejects(hub.finishHubLogin(third.token, backup, ctx()), /já usado/);
  const oks = (await hub.listEntries()).filter((e) => e.result === 'ok');
  assert.deepEqual(oks.map((e) => e.new_device), [1, 1]);
  await db().run('DELETE FROM admin_entries');
});

test('senha errada, conta de lojista e e-mail desconhecido respondem igual e ficam registrados', async () => {
  for (const [email, pass] of [['dono@athenys.test', 'errada'], ['loja@um.test', 'senha12345'], ['ninguem@x.test', 'x']]) {
    await assert.rejects(hub.startHubLogin(email, pass, ctx({ ip: '10.0.0.9' })), /E-mail ou senha incorretos/);
  }
  assert.equal((await hub.listEntries()).filter((e) => e.result === 'senha').length, 3);
  // Na tela pública, a senha certa da equipe também parece errada.
  await assert.rejects(loginUser('dono@athenys.test', PASS), /E-mail ou senha incorretos/);
  await db().run('DELETE FROM admin_entries');
});

test('cinco erros travam o lugar de onde vieram, sem trancar o dono fora', async () => {
  for (let i = 0; i < 5; i++) await assert.rejects(hub.startHubLogin('dono@athenys.test', 'errada', ctx({ ip: '66.6.6.6' })), /incorretos/);
  await assert.rejects(hub.startHubLogin('dono@athenys.test', PASS, ctx({ ip: '66.6.6.6' })), /Muitas tentativas/);
  assert.ok((await hub.startHubLogin('dono@athenys.test', PASS, ctx())).token);
  await db().run('DELETE FROM admin_entries');
});

test('só duas contas entram', async () => {
  const second = await createAdmin(rootId, { email: 'socio@athenys.test', name: 'Sócio' });
  await assert.rejects(createAdmin(rootId, { email: 'terceiro@athenys.test', name: 'Terceiro' }), /Só 2 pessoas/);
  await db().run(`INSERT INTO users (id, email, name, password_hash, role, created_at) SELECT 'usr_antigo', 'antigo@athenys.test', 'Antigo', password_hash, 'admin', '2099-01-01' FROM users WHERE id = ?`, [rootId]);
  assert.deepEqual(await allowedAdminIds(), [rootId, second.id]);
  await assert.rejects(hub.startHubLogin('antigo@athenys.test', PASS, ctx()), /E-mail ou senha incorretos/);
  assert.equal((await hub.listEntries())[0].result, 'sem_acesso');
  await setAdminRestricted(rootId, second.id, true);
  assert.deepEqual(await allowedAdminIds(), [rootId, 'usr_antigo']);
  await assert.rejects(setAdminRestricted(rootId, second.id, false), /Só 2 pessoas/);
  await db().run(`DELETE FROM users WHERE id = 'usr_antigo'`);
  await db().run('DELETE FROM admin_entries');
});

test('sessão cai parada, em outro navegador e quando é encerrada', async () => {
  const open = async () => {
    const id = sha256(randomToken());
    await db().run('INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)', [id, rootId, new Date().toISOString(), '2099-01-01T00:00:00.000Z']);
    await hub.registerHubSession(id, rootId, ctx());
    return id;
  };
  const a = await open();
  assert.equal((await hub.readHubSession(a, ctx().userAgent))?.id, rootId);
  assert.equal(await hub.readHubSession(a, 'Outro navegador'), null);
  assert.equal(await hub.readHubSession(a, ctx().userAgent), null, 'o roubo da sessão derruba a original');
  const b = await open();
  await db().run('UPDATE admin_sessions SET last_seen_at = ? WHERE session_id = ?', [new Date(Date.now() - 31 * 60_000).toISOString(), b]);
  assert.equal(await hub.readHubSession(b, ctx().userAgent), null);
  const c = await open();
  await hub.endHubSession(rootId, c.slice(0, 12));
  assert.equal(await hub.readHubSession(c, ctx().userAgent), null);
  // Uma sessão comum (sem passar pelo código) não abre o painel.
  const d = sha256('d');
  await db().run('INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)', [d, rootId, new Date().toISOString(), '2099-01-01T00:00:00.000Z']);
  assert.equal(await hub.readHubSession(d, ctx().userAgent), null);
});

test('confirmação com código dentro do painel', async () => {
  await assert.rejects(hub.confirmWithCode(rootId, '000000'), /Código incorreto/);
  await hub.confirmWithCode(rootId, await freshCode());
});

test('taxa nova vale na hora, inclusive sobre uma taxa própria do Pix', async () => {
  await setMethodTerms(merchantId, 'pix', { feeBps: 900, fixedFeeCents: 100, releaseDays: 0 }, rootId);
  await updateMerchantFees(merchantId, 499, 150, rootId);
  const t = await resolveTerms(merchantId);
  assert.deepEqual([t.feeBps, t.fixedFeeCents], [499, 150]);
  assert.equal((await listSellerFees()).find((r) => r.id === merchantId)?.fee_bps, 499);
  assert.equal((await listSellerFees('nada disso')).length, 0);
  await assert.rejects(updateMerchantFees(merchantId, 2001, 0, rootId), /0 a 20%/);
});

test('bloquear guarda a etapa e liberar volta para ela', async () => {
  await db().run(`UPDATE merchants SET status = 'under_review' WHERE id = ?`, [merchantId]);
  await assert.rejects(blockMerchant(merchantId, rootId, ' '), /motivo/);
  await blockMerchant(merchantId, rootId, 'Documento falso');
  assert.equal((await merchant()).status, 'suspended');
  await unblockMerchant(merchantId, rootId);
  assert.equal((await merchant()).status, 'under_review', 'liberar não aprova o cadastro');
  await db().run(`UPDATE merchants SET status = 'approved' WHERE id = ?`, [merchantId]);
});

test('saque manual: pedido, recusa devolve, e só libera com a opção ligada', async () => {
  await addLedgerEntry(merchantId, 'adjustment', 'aj1', 20_000, 'Teste');
  Object.assign(process.env, { PIX_PROVIDER: 'efi', PIX_ALLOW_WITHOUT_SPLIT: 'true', EFI_CLIENT_ID: 'x', EFI_CLIENT_SECRET: 'x', EFI_CERT_P12_BASE64: 'eA==', EFI_PIX_KEY: 'x' });
  await assert.rejects(requestWithdrawal(await merchant(), 10_000, 'chave@pix'), /indisponíveis/);
  await setSetting('manual_payouts', '1');
  const id = await requestWithdrawal(await merchant(), 10_000, 'chave@pix');
  assert.deepEqual((await getQueues()).withdrawals, 1);
  await assert.rejects(closeMerchant(merchantId, rootId), /saque em aberto/);
  await reviewWithdrawal(id, 'reject', rootId, 'Chave errada');
  assert.equal(await getBalanceCents(merchantId), 20_000);
  assert.equal((await getHubTotals('tudo')).owedCents, 20_000);
});

test('suporte: seller escreve, equipe responde, e uma loja não lê a conversa de outra', async () => {
  const m = await merchant();
  const id = await openTicket(m, m.user_id, 'taxas', 'Quero uma taxa menor');
  assert.equal((await getQueues()).tickets, 1);
  await adminReply(rootId, id, 'Pode ser 4,99%');
  assert.equal((await getQueues()).tickets, 0);
  await merchantReply(m, m.user_id, id, 'Fechado');
  assert.deepEqual((await readTicket(id, m.id))?.messages.map((x) => x.author), ['merchant', 'admin', 'merchant']);
  assert.equal(await readTicket(id, 'outra-loja'), null);
  await assert.rejects(merchantReply({ id: 'outra-loja', brand_name: 'X' }, 'u', id, 'oi oi'), /não encontrada/);
  await assert.rejects(openTicket(m, m.user_id, 'inventado', 'oi oi'), /assunto/);
  await setTicketClosed(rootId, id, true);
  assert.equal((await adminTickets('abertos')).length, 0);
  assert.equal((await adminTickets('resolvidos')).length, 1);
});

test('excluir a conta corta o acesso, guarda as vendas e dá para restaurar', async () => {
  await assert.rejects(closeMerchant(merchantId, rootId), /200,00 de saldo/);
  await closeMerchant(merchantId, rootId, true);
  assert.equal(await getBalanceCents(merchantId), 20_000, 'o saldo continua registrado');
  const m = await merchant();
  assert.equal(m.status, 'suspended');
  await assert.rejects(loginUser('loja@um.test', 'senha12345'), /incorretos/);
  await assert.rejects(loginUser(`excluida:${m.user_id}`, 'senha12345'), /incorretos/);
  assert.ok((await count('SELECT COUNT(*) AS n FROM ledger_entries WHERE merchant_id = ?', [merchantId])) > 0);
  await assert.rejects(unblockMerchant(merchantId, rootId), /Restaurar/);
  assert.equal((await listSellerFees()).length, 0);
  await reopenMerchant(merchantId, rootId);
  assert.equal((await merchant()).status, 'approved');
  assert.equal((await loginUser('loja@um.test', 'senha12345')).id, m.user_id);
});

test('volume de transações: soma por situação, por hora e por dia, funil e avisos de saque', async () => {
  const m = await merchant();
  const now = Date.parse('2027-02-10T15:30:00.000Z'); // 12h30 em Brasília
  await db().run(`INSERT INTO payment_links (id, merchant_id, name, amount_cents, created_at) VALUES ('lk1', ?, 'Produto', 10000, '2027-02-01')`, [m.id]);
  const pay = (id: string, status: string, cents: number, at: string, link: string | null, expires = '2027-02-28') => db().run(
    `INSERT INTO payments (id, merchant_id, payment_link_id, status, amount_cents, customer_name, pix_txid, pix_code, expires_at, paid_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'Ana', ?, 'x', ?, ?, ?, ?)`,
    [id, m.id, link, status, cents, id, expires, status === 'paid' ? at : null, at, at],
  );
  await pay('v1', 'paid', 10_000, '2027-02-10T13:05:00.000Z', 'lk1');
  await pay('v2', 'pending', 5_000, '2027-02-10T13:40:00.000Z', 'lk1');
  await pay('v3', 'pending', 3_000, '2027-02-10T04:00:00.000Z', null, '2027-02-10T04:30:00.000Z');
  await pay('v4', 'paid', 20_000, '2027-02-10T02:59:00.000Z', null); // 23h59 do dia 9 em Brasília
  await db().run(`INSERT INTO tracking_visits (id, merchant_id, link_id, visitor_id, created_at) VALUES ('vi1', ?, 'lk1', 'visitante1', '2027-02-10T13:00:00.000Z'), ('vi2', ?, 'lk1', 'visitante2', '2027-02-10T13:00:00.000Z'), ('vi3', ?, 'lk1', 'visitante3', '2027-02-10T13:00:00.000Z')`, [m.id, m.id, m.id]);
  const day = await getHubVolume('hoje', now);
  assert.equal(day.buckets.length, 24);
  assert.deepEqual([day.created.count, day.paid.cents, day.waiting.cents, day.expired.cents], [3, 10_000, 5_000, 3_000]);
  assert.deepEqual(day.buckets.find((b) => b.label === '10h'), { key: '2027-02-10T10', label: '10h', count: 2, cents: 15_000, paidCount: 1, paidCents: 10_000 });
  assert.equal(day.previousCents, 20_000);
  assert.deepEqual(day.funnel, { visits: 3, created: 2, paid: 1 });
  const week = await getHubVolume('7', now);
  assert.equal(week.buckets.length, 7);
  assert.deepEqual(week.buckets.slice(-2).map((b) => [b.label, b.cents]), [['09/02', 20_000], ['10/02', 18_000]]);
  assert.equal(week.sellers[0].cents, 30_000);
  assert.equal((await getHubVolume('tudo', now)).buckets.at(-1)?.label, '02/2027');

  await addLedgerEntry(m.id, 'adjustment', 'aj3', 50_000, 'Teste');
  const id = await requestWithdrawal(await merchant(), 10_000, 'chave@pix');
  assert.equal((await pendingWithdrawals())[0].id, id);
  assert.equal((await latestNotices()).find((n) => n.key === `saque:${id}`)?.href, `/login/hub/saques#${id}`);
});
