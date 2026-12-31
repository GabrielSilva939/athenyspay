import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'chacalpay-kyc-')), 'kyc.db');
process.env.PIX_KEY = 'chacalpay@teste.com.br';

let d: any;
let k: any;
let merchantId = '';
let cpfMerchantId = '';
let adminId = 'usr_admin_kyc';

const pdf = (size: number) => Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(size, 0x41)]);
const jpg = (size: number) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(size, 0x20)]);
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(50, 1)]);

async function merchantRow(id: string) {
  return d.db.db().first('SELECT id, document FROM merchants WHERE id = ?', [id]);
}

before(async () => {
  d = {
    db: require('../../src/lib/db'),
    users: require('../../src/lib/domain/users'),
    merchants: require('../../src/lib/domain/merchants'),
  };
  k = require('../../src/lib/domain/kyc');
  await d.db.migrate();
  const cnpj = await d.users.registerMerchant({ name: 'Loja KYC', email: 'kyc@chacalpay.test', password: 'senha12345' });
  merchantId = cnpj.merchantId;
  await d.merchants.updateProfile(merchantId, { brandName: 'Loja KYC', legalName: 'KYC LTDA', document: '11222333000181', website: '', phone: '', withdrawalPixKey: 'kyc@chacalpay.test' });
  const cpf = await d.users.registerMerchant({ name: 'Loja CPF', email: 'cpf-kyc@chacalpay.test', password: 'senha12345' });
  cpfMerchantId = cpf.merchantId;
  await d.merchants.updateProfile(cpfMerchantId, { brandName: 'Loja CPF', legalName: 'Maria Silva', document: '52998224725', website: '', phone: '', withdrawalPixKey: 'cpf-kyc@chacalpay.test' });
  await d.db.db().run("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, 'adm-kyc@t.test', 'Adm', 'x', 'admin', '2026-01-01')", [adminId]);
});

test('detecta tipo pelo conteúdo, não pelo nome', () => {
  assert.equal(k.detectMime(pdf(10)), 'application/pdf');
  assert.equal(k.detectMime(jpg(10)), 'image/jpeg');
  assert.equal(k.detectMime(png), 'image/png');
  assert.equal(k.detectMime(Buffer.from('<html><script>alert(1)</script>')), null);
  assert.equal(k.detectMime(Buffer.from([])), null);
});

test('nome do arquivo é limpo de caminho e caracteres perigosos', () => {
  assert.equal(k.safeFilename('../../etc/passwd'), 'passwd');
  assert.equal(k.safeFilename('<b>"contrato".pdf'), 'bcontrato.pdf');
  assert.equal(k.safeFilename(''), 'documento');
  assert.ok(k.safeFilename('a'.repeat(300)).length <= 120);
});

test('obrigatórios dependem de CPF ou CNPJ, sem comprovante de endereço', async () => {
  assert.deepEqual(k.requiredKinds({ document: '52998224725' }), ['doc_frente', 'doc_verso', 'selfie_documento']);
  assert.deepEqual(k.requiredKinds({ document: '11222333000181' }), ['contrato_social', 'doc_frente', 'doc_verso', 'selfie_documento']);
  // Com o tipo informado, vale o tipo e não o tamanho do documento
  assert.deepEqual(k.requiredKinds({ document: '11222333000181' }, 'pf'), ['doc_frente', 'doc_verso', 'selfie_documento']);
  assert.deepEqual(k.requiredKinds({ document: '52998224725' }, 'pj'), ['contrato_social', 'doc_frente', 'doc_verso', 'selfie_documento']);
  for (const kinds of [k.requiredKinds({ document: '52998224725' }), k.requiredKinds({ document: '11222333000181' })]) {
    assert.equal(kinds.includes('comprovante_endereco'), false);
  }
});

test('limites de envio: vazio, grande demais, formato inválido e tipo desconhecido', async () => {
  const m = await merchantRow(merchantId);
  await assert.rejects(k.uploadKycFile(m, 'doc_frente', 'a.pdf', Buffer.alloc(0), adminId), /vazio/);
  await assert.rejects(k.uploadKycFile(m, 'doc_frente', 'a.pdf', pdf(k.KYC_MAX_BYTES), adminId), /1 MB/);
  await assert.rejects(k.uploadKycFile(m, 'doc_frente', 'a.exe', Buffer.from('MZ....'), adminId), /Formato não aceito/);
  await assert.rejects(k.uploadKycFile(m, 'selfie_hack', 'a.pdf', pdf(10), adminId), /Tipo de documento inválido/);
});

test('comprovante de endereço não é aceito em nenhum tipo de conta', async () => {
  const cnpj = await merchantRow(merchantId);
  const cpf = await merchantRow(cpfMerchantId);
  await assert.rejects(k.uploadKycFile(cnpj, 'comprovante_endereco', 'conta-luz.pdf', pdf(100), adminId), /não se aplica/);
  await assert.rejects(k.uploadKycFile(cpf, 'comprovante_endereco', 'conta-luz.pdf', pdf(100), adminId), /não se aplica/);
  const items = await k.getKycItems(cpf);
  assert.equal(items.some((i: any) => i.kind === 'comprovante_endereco'), false);
});

test('arquivo grande é dividido em partes e volta idêntico', async () => {
  const m = await merchantRow(merchantId);
  const original = pdf(300_000);
  const id = await k.uploadKycFile(m, 'doc_frente', '../rg frente e verso.pdf', original, adminId);
  const stored = await d.db.db().first('SELECT chunks, filename, sha256, size_bytes FROM kyc_files WHERE id = ?', [id]);
  assert.ok(stored.chunks > 1, 'deve ter mais de uma parte');
  assert.equal(stored.filename, 'rg frente e verso.pdf');
  assert.equal(stored.size_bytes, original.length);
  const back = await k.readKycFile(id);
  assert.ok(back.bytes.equals(original));
  assert.equal(back.sha256, stored.sha256);
});

test('estado por tipo: CNPJ exige contrato social, frente, verso e selfie', async () => {
  const m = await merchantRow(merchantId);
  let items = await k.getKycItems(m);
  assert.equal(k.isKycComplete(items), false);
  assert.deepEqual(items.filter((i: any) => i.required).map((i: any) => i.kind).sort(), ['contrato_social', 'doc_frente', 'doc_verso', 'selfie_documento']);
  const frente = await k.uploadKycFile(m, 'doc_frente', 'frente.png', png, adminId);
  const verso = await k.uploadKycFile(m, 'doc_verso', 'verso.png', png, adminId);
  const selfie = await k.uploadKycFile(m, 'selfie_documento', 'selfie.png', png, adminId);
  items = await k.getKycItems(m);
  assert.equal(k.isKycComplete(items), false, 'falta o contrato social');
  const contrato = await k.uploadKycFile(m, 'contrato_social', 'contrato.png', png, adminId);
  items = await k.getKycItems(m);
  assert.equal(k.isKycComplete(items), true, 'todos enviados, mesmo sem aprovação');
  assert.equal(items.find((i: any) => i.kind === 'contrato_social').state, 'pending');
  assert.equal(k.isKycApproved(items), false);
  await assert.rejects(k.assertKycApproved(merchantId), /sem aprovação/);
  for (const id of [frente, verso, selfie, contrato]) await k.reviewKycFile(id, 'approve', adminId);
  await assert.rejects(k.reviewKycFile(contrato, 'approve', adminId), /já foi analisado/);
  items = await k.getKycItems(m);
  assert.equal(k.isKycApproved(items), true);
  await k.assertKycApproved(merchantId);
});

test('rejeição exige motivo e o último envio define o estado', async () => {
  const m = await merchantRow(merchantId);
  const novo = await k.uploadKycFile(m, 'doc_frente', 'frente-2.jpg', jpg(2000), adminId);
  await assert.rejects(k.reviewKycFile(novo, 'reject', adminId, '  '), /motivo/);
  await k.reviewKycFile(novo, 'reject', adminId, 'Foto cortada');
  let after = await k.getKycItems(m);
  assert.equal(after.find((i: any) => i.kind === 'doc_frente').state, 'rejected');
  assert.equal(k.isKycApproved(after), false);
  // novo envio substitui: o último é o que vale
  const trocado = await k.uploadKycFile(m, 'doc_frente', 'frente-3.jpg', jpg(2100), adminId);
  after = await k.getKycItems(m);
  assert.equal(after.find((i: any) => i.kind === 'doc_frente').file.id, trocado);
  await k.reviewKycFile(trocado, 'approve', adminId);
  after = await k.getKycItems(m);
  assert.equal(k.isKycApproved(after), true);
});

test('CPF exige frente, verso e selfie segurando o documento', async () => {
  const m = await merchantRow(cpfMerchantId);
  const frente = await k.uploadKycFile(m, 'doc_frente', 'cnh-frente.pdf', pdf(100), adminId);
  const verso = await k.uploadKycFile(m, 'doc_verso', 'cnh-verso.pdf', pdf(100), adminId);
  let items = await k.getKycItems(m);
  assert.equal(k.isKycComplete(items), false, 'falta a selfie');
  const selfie = await k.uploadKycFile(m, 'selfie_documento', 'selfie.png', png, adminId);
  items = await k.getKycItems(m);
  assert.equal(k.isKycComplete(items), true);
  assert.equal(items.filter((i: any) => i.required).length, 3);
  for (const id of [frente, verso, selfie]) await k.reviewKycFile(id, 'approve', adminId);
  await k.assertKycApproved(cpfMerchantId);
});

test('conta sem documentos não pode ser aprovada', async () => {
  const sem = await d.users.registerMerchant({ name: 'Loja Sem Docs', email: 'sem-docs@chacalpay.test', password: 'senha12345' });
  await assert.rejects(k.assertKycApproved(sem.merchantId), /não enviado/);
});

test('ações de KYC ficam na auditoria', async () => {
  const rows = await d.db.db().all("SELECT DISTINCT action FROM audit_logs WHERE action LIKE 'kyc.%' ORDER BY action");
  assert.deepEqual(rows.map((r: any) => r.action), ['kyc.approved', 'kyc.rejected', 'kyc.uploaded']);
});

test('pedido de correção devolve o cadastro com o motivo e só mexe nas fotos marcadas', async () => {
  const { registerMerchant } = d.users;
  const { merchantId: id } = await registerMerchant({ name: 'Loja Correção', email: 'correcao@chacalpay.test', password: 'senha12345' });
  await d.merchants.updateProfile(id, { brandName: 'Loja Correção', legalName: 'Ana Souza', document: '52998224725', website: '', phone: '', withdrawalPixKey: 'c@chacalpay.test' });
  const m = await merchantRow(id);
  for (const kind of ['doc_frente', 'doc_verso', 'selfie_documento']) await k.uploadKycFile(m, kind, `${kind}.jpg`, jpg(40), null);
  const review = () => d.db.db().run("UPDATE merchants SET status = 'under_review' WHERE id = ?", [id]);
  const status = () => d.db.db().first('SELECT status, status_reason FROM merchants WHERE id = ?', [id]);
  const files = async () => Object.fromEntries((await k.getKycItems(m)).map((i: any) => [i.kind, i]));

  await assert.rejects(k.askForFix(id, ['dados'], 'Dados diferentes', adminId), /já foi analisado/);
  await review();
  assert.ok((await d.merchants.reviewQueue()).some((q: any) => q.id === id), 'está na fila');
  const before = await files();
  await assert.rejects(k.askForFix(id, [before.doc_frente.file.id], ' ', adminId), /motivo/);
  await assert.rejects(k.askForFix(id, ['kyc_de_outra_loja'], 'Foto escura', adminId), /Marque/);
  assert.equal((await status()).status, 'under_review', 'pedido inválido não muda nada');

  await k.askForFix(id, [before.doc_frente.file.id, before.selfie_documento.file.id], 'Foto escura', adminId);
  const after = await files();
  assert.deepEqual([after.doc_frente.state, after.doc_verso.state, after.selfie_documento.state], ['rejected', 'pending', 'rejected']);
  assert.equal((await status()).status, 'rejected');
  assert.match((await status()).status_reason, /Foto escura/);
  assert.ok(!(await d.merchants.reviewQueue()).some((q: any) => q.id === id), 'saiu da fila');

  await review();
  await k.askForFix(id, ['dados'], 'CPF diferente do documento', adminId);
  assert.equal((await files()).doc_verso.state, 'pending', 'só os dados foram apontados');
  assert.match((await status()).status_reason, /Dados do cadastro.*CPF diferente/);
});
