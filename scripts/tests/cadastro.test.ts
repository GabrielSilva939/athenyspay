import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'chacalpay-cadastro-')), 'cadastro.db');
process.env.PIX_KEY = 'chacalpay@teste.com.br';

let db: any;
let users: any;
let profile: any;
let kyc: any;
let util: any;
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);

before(async () => {
  db = require('../../src/lib/db');
  users = require('../../src/lib/domain/users');
  profile = require('../../src/lib/domain/profile');
  kyc = require('../../src/lib/domain/kyc');
  util = require('../../src/lib/util');
  await db.migrate();
});

test('CPF e CNPJ são validados pelos dígitos verificadores', () => {
  assert.equal(util.isValidCpf('11144477735'), true);
  assert.equal(util.isValidCpf('11144477736'), false);
  assert.equal(util.isValidCpf('11111111111'), false);
  assert.equal(util.isValidCnpj('11222333000181'), true);
  assert.equal(util.isValidCnpj('11222333000182'), false);
  assert.equal(util.isValidCnpj('00000000000000'), false);
});

test('cadastro como pessoa física exige CPF válido; como jurídica exige CNPJ e razão social', async () => {
  await assert.rejects(
    users.registerMerchant({ name: 'Loja PF', email: 'pf-invalido@t.test', password: 'senha12345', personType: 'pf', document: '11144477736', responsibleName: 'Maria da Silva', phone: '31999990000' }),
    /CPF inválido/,
  );
  await assert.rejects(
    users.registerMerchant({ name: 'Loja PJ', email: 'pj-sem-razao@t.test', password: 'senha12345', personType: 'pj', document: '11222333000181', responsibleName: 'João Souza', phone: '31999990000' }),
    /razão social/,
  );
});

test('cadastro PJ grava tipo, CNPJ, razão social e responsável', async () => {
  const r = await users.registerMerchant({
    name: 'Loja PJ', email: 'pj@t.test', password: 'senha12345', personType: 'pj', document: '11.222.333/0001-81',
    legalName: 'Loja Ltda', responsibleName: 'João Souza', phone: '(31) 99999-0000',
  });
  const m = await db.db().first('SELECT * FROM merchants WHERE id = ?', [r.merchantId]);
  assert.equal(m.document, '11222333000181');
  assert.equal(m.legal_name, 'Loja Ltda');
  assert.equal(m.phone, '31999990000');
  const p = await profile.getProfile(r.merchantId);
  assert.equal(p.person_type, 'pj');
  assert.equal(p.responsible_name, 'João Souza');
});

test('envio para análise é manual: só envia com dados e documentos completos', async () => {
  const r = await users.registerMerchant({
    name: 'Loja Manual', email: 'manual@t.test', password: 'senha12345', personType: 'pf', document: '11144477735',
    responsibleName: 'Ana Pereira', phone: '31988887777',
  });
  const merchant = await db.db().first('SELECT * FROM merchants WHERE id = ?', [r.merchantId]);
  // Sem dados completos e sem documentos: não envia e não muda o status.
  await assert.rejects(profile.sendForReview(r.merchantId), /Falta preencher/);

  await profile.saveProfile(merchant, {
    personType: 'pf', document: '111.444.777-35', legalName: '', responsibleName: 'Ana Pereira', birthDate: '1990-05-10',
    motherName: 'Lia Pereira', phone: '31988887777', zip: '30130-000', street: 'Av. Afonso Pena', number: '1000',
    complement: '', district: 'Centro', city: 'Belo Horizonte', state: 'mg',
  }, null);
  await assert.rejects(profile.sendForReview(r.merchantId), /documento: Frente do documento/, 'faltam os documentos');

  await kyc.uploadKycFile(merchant, 'doc_frente', 'frente.jpg', JPEG, 'usr_teste');
  await kyc.uploadKycFile(merchant, 'doc_verso', 'verso.jpg', JPEG, 'usr_teste');
  await assert.rejects(profile.sendForReview(r.merchantId), /Selfie/, 'ainda falta a selfie');
  let after = await db.db().first('SELECT status FROM merchants WHERE id = ?', [r.merchantId]);
  assert.equal(after.status, 'incomplete', 'nada é enviado sozinho');

  await kyc.uploadKycFile(merchant, 'selfie_documento', 'selfie.jpg', JPEG, 'usr_teste');
  await profile.sendForReview(r.merchantId);
  after = await db.db().first('SELECT status FROM merchants WHERE id = ?', [r.merchantId]);
  assert.equal(after.status, 'under_review');
  await assert.rejects(profile.sendForReview(r.merchantId), /já foi enviado/);
  const p = await profile.getProfile(r.merchantId);
  assert.equal(p.state, 'MG');
});

test('etapas de dados mudam conforme PF ou PJ, sem "Dados da empresa" para CPF', async () => {
  const pf = await users.registerMerchant({ name: 'Etapa PF', email: 'etapa-pf@t.test', password: 'senha12345', personType: 'pf', document: '11144477735', responsibleName: 'Ana Pereira', phone: '31988887777' });
  const pj = await users.registerMerchant({ name: 'Etapa PJ', email: 'etapa-pj@t.test', password: 'senha12345', personType: 'pj', document: '11222333000181', legalName: 'Etapa Ltda', responsibleName: 'João Souza', phone: '31988887777' });
  const mPF = await db.db().first('SELECT * FROM merchants WHERE id = ?', [pf.merchantId]);
  const mPJ = await db.db().first('SELECT * FROM merchants WHERE id = ?', [pj.merchantId]);
  const stepsPF = profile.cadastroProgress(mPF, await profile.getProfile(pf.merchantId), await kyc.getKycItems(mPF));
  const stepsPJ = profile.cadastroProgress(mPJ, await profile.getProfile(pj.merchantId), await kyc.getKycItems(mPJ));
  assert.equal(stepsPF[1].label, 'Dados pessoais e endereço');
  assert.equal(stepsPJ[1].label, 'Dados da empresa e endereço');
  assert.ok(!stepsPF.some((s: any) => s.label === 'Dados da empresa'));
  // Não pede tipo de conta: já veio do cadastro
  assert.ok(!stepsPF[1].detail.includes('Tipo de conta'));
  assert.ok(!stepsPJ[1].detail.includes('Tipo de conta'));
});

test('conta antiga sem tipo salvo: o tipo sai do documento', async () => {
  const r = await users.registerMerchant({ name: 'Conta Antiga', email: 'antiga@t.test', password: 'senha12345' });
  await db.db().run("UPDATE merchants SET document = '11222333000181' WHERE id = ?", [r.merchantId]);
  const m = await db.db().first('SELECT * FROM merchants WHERE id = ?', [r.merchantId]);
  assert.equal(profile.resolvePersonType(m, null), 'pj');
  const steps = profile.cadastroProgress(m, null, await kyc.getKycItems(m));
  assert.equal(steps[1].label, 'Dados da empresa e endereço');
});

test('andamento mostra etapas e o motivo de reprovação', async () => {
  const r = await users.registerMerchant({ name: 'Loja Passos', email: 'passos@t.test', password: 'senha12345' });
  const merchant = await db.db().first('SELECT * FROM merchants WHERE id = ?', [r.merchantId]);
  const items = await kyc.getKycItems(merchant);
  const steps = profile.cadastroProgress(merchant, null, items);
  assert.equal(steps.length, 5);
  assert.equal(steps[0].state, 'done');
  assert.equal(steps[1].state, 'current');
  assert.match(steps[1].detail, /Falta preencher/);
  const rejected = profile.cadastroProgress({ ...merchant, status: 'rejected', status_reason: 'Documento ilegível' }, null, items);
  assert.equal(rejected[3].state, 'rejected');
  assert.match(rejected[3].detail, /Documento ilegível/);
});
