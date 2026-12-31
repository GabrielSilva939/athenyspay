import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'chacalpay-provider-')), 'provider.db');
process.env.PIX_KEY = 'chacalpay@teste.com.br';
delete process.env.PIX_PROVIDER;

let d: any;
let merchant: any;
let efiEnvBackup: NodeJS.ProcessEnv;

/** Parceiro falso, só para os testes: tudo habilitado, cobranças em memória. */
function fakePartner(caps = { subaccount: true, split: true, payout: true }) {
  const charges = new Map<string, { amountCents: number; state: string; endToEndId?: string }>();
  return {
    name: 'fake',
    capabilities: caps,
    charges,
    async createSubaccount() { return { ref: 'sacc_test_1' }; },
    async createCharge(input: any) {
      charges.set(input.txid, { amountCents: input.amountCents, state: 'pending' });
      return { providerChargeId: input.txid, copyPaste: `00020126FAKE${input.txid}` };
    },
    async getCharge(txid: string) {
      const c = charges.get(txid)!;
      return { state: c.state, amountCents: c.amountCents, endToEndId: c.endToEndId ?? null };
    },
    async payout() { return { ref: 'po_1' }; },
  };
}

before(async () => {
  d = {
    db: require('../../src/lib/db'),
    users: require('../../src/lib/domain/users'),
    payments: require('../../src/lib/domain/payments'),
    provider: require('../../src/lib/domain/provider'),
    partners: require('../../src/lib/providers'),
    efi: require('../../src/lib/providers/efi'),
    ledger: require('../../src/lib/domain/ledger'),
  };
  await d.db.migrate();
  // O parceiro falso não está na lista da plataforma: a liberação dele entra direto no banco, em toda conta criada.
  await d.db.db().run("CREATE TRIGGER libera AFTER INSERT ON merchants BEGIN INSERT INTO merchant_pix_grants (merchant_id, provider, created_at) VALUES (NEW.id, 'fake', 'x'); END");
  const r = await d.users.registerMerchant({ name: 'Loja Provedor', email: 'prov@t.test', password: 'senha12345', personType: 'pj', document: '11222333000181', legalName: 'Loja Provedor Ltda', responsibleName: 'Ana Souza', phone: '31999990000' });
  await d.db.db().run("UPDATE merchants SET status = 'approved' WHERE id = ?", [r.merchantId]);
  merchant = await d.db.db().first('SELECT * FROM merchants WHERE id = ?', [r.merchantId]);
  efiEnvBackup = { ...process.env };
});

test('sem parceiro configurado, o modo atual continua valendo', async () => {
  d.partners.setPixProviderForTests(null);
  const { payment } = await d.payments.createPayment(merchant, { amountCents: 1000, customerName: 'Comprador Teste', actor: { type: 'merchant' } });
  assert.match(payment.pix_code, /PIX|BR\.GOV|0002/i);
  assert.notEqual(payment.pix_txid.length, 32);
});

let partnerShared: ReturnType<typeof fakePartner>;
test('com parceiro, a cobrança sai do parceiro e fica registrada para conciliação', async () => {
  const partner = (partnerShared = fakePartner());
  d.partners.setPixProviderForTests(partner);
  await d.provider.ensureProviderAccount(merchant);
  const { payment } = await d.payments.createPayment(merchant, { amountCents: 2500, customerName: 'Comprador Parceiro', actor: { type: 'merchant' } });
  assert.equal(payment.pix_txid.length, 32);
  assert.match(payment.pix_code, /^00020126FAKE/);
  const ref = await d.db.db().first('SELECT provider_charge_id FROM payment_provider_refs WHERE payment_id = ?', [payment.id]);
  assert.equal(ref.provider_charge_id, payment.pix_txid);
});

test('conciliação marca como paga só com valor igual ao da cobrança', async () => {
  const partner = partnerShared;
  d.partners.setPixProviderForTests(partner);
  const { payment } = await d.payments.createPayment(merchant, { amountCents: 3000, customerName: 'Comprador Valor', actor: { type: 'merchant' } });
  partner.charges.get(payment.pix_txid)!.state = 'paid';
  partner.charges.get(payment.pix_txid)!.amountCents = 2999; // valor divergente
  let r = await d.payments.reconcileProviderPayments();
  assert.equal(r.paid, 0);
  partner.charges.get(payment.pix_txid)!.amountCents = 3000;
  r = await d.payments.reconcileProviderPayments();
  assert.ok(r.paid >= 1);
  const row = await d.db.db().first('SELECT status FROM payments WHERE id = ?', [payment.id]);
  assert.equal(row.status, 'paid');
});

test('conciliação isola erro de uma cobrança e segue com as demais', async () => {
  const partner = partnerShared;
  d.partners.setPixProviderForTests(partner);
  // cobrança que o parceiro não conhece (erro na consulta)
  await d.db.db().run("INSERT INTO payment_provider_refs (payment_id, provider, provider_charge_id, created_at) SELECT id, 'fake', 'txid_inexistente_123456789012345', created_at FROM payments WHERE merchant_id = ? AND status = 'pending' LIMIT 1", [merchant.id]);
  const r = await d.payments.reconcileProviderPayments();
  assert.ok(r.failed >= 1);
});

test('sem split confirmado, o parceiro não cria cobrança (o dinheiro não pode ir inteiro para a plataforma)', async () => {
  d.partners.setPixProviderForTests(fakePartner({ subaccount: true, split: false, payout: false }));
  await assert.rejects(
    d.payments.createPayment(merchant, { amountCents: 1000, customerName: 'Comprador Sem Split', actor: { type: 'merchant' } }),
    /aguardando a integração/,
  );
});

test('sem split, com PIX_ALLOW_WITHOUT_SPLIT ligada, a cobrança sai do parceiro sem subconta', async () => {
  const other = await d.users.registerMerchant({ name: 'Loja Sem Split', email: 'semsplit@t.test', password: 'senha12345', personType: 'pf', document: '52998224725', responsibleName: 'Rita Lima', phone: '31977776666' });
  await d.db.db().run("UPDATE merchants SET status = 'approved' WHERE id = ?", [other.merchantId]);
  const m = await d.db.db().first('SELECT * FROM merchants WHERE id = ?', [other.merchantId]);
  const partner = fakePartner({ subaccount: false, split: false, payout: false });
  d.partners.setPixProviderForTests(partner);
  process.env.PIX_ALLOW_WITHOUT_SPLIT = 'false';
  await assert.rejects(d.payments.createPayment(m, { amountCents: 1500, customerName: 'Comprador X', actor: { type: 'merchant' } }), /aguardando a integração/);
  process.env.PIX_ALLOW_WITHOUT_SPLIT = 'true';
  try {
    const { payment } = await d.payments.createPayment(m, { amountCents: 1500, customerName: 'Comprador Sem Split', actor: { type: 'merchant' } });
    assert.match(payment.pix_code, /^00020126FAKE/);
    // conferência imediata (página de pagamento): pago no parceiro vira pago aqui na hora
    assert.equal(await d.payments.checkProviderPayment(payment.id), false);
    partner.charges.get(payment.pix_txid)!.state = 'paid';
    assert.equal(await d.payments.checkProviderPayment(payment.id), true);
    const row = await d.db.db().first('SELECT status FROM payments WHERE id = ?', [payment.id]);
    assert.equal(row.status, 'paid');
  } finally {
    delete process.env.PIX_ALLOW_WITHOUT_SPLIT;
  }
});

test('PIX_ALLOW_WITHOUT_SPLIT: só vale quando preenchida e diferente de false/0', () => {
  const { allowWithoutSplit } = d.partners;
  assert.equal(allowWithoutSplit({}), false);
  assert.equal(allowWithoutSplit({ PIX_ALLOW_WITHOUT_SPLIT: 'false' }), false);
  assert.equal(allowWithoutSplit({ PIX_ALLOW_WITHOUT_SPLIT: '0' }), false);
  assert.equal(allowWithoutSplit({ PIX_ALLOW_WITHOUT_SPLIT: 'true' }), true);
  assert.equal(allowWithoutSplit({ PIX_ALLOW_WITHOUT_SPLIT: '1' }), true);
});

test('lojista sem subconta ativa não recebe cobrança pelo parceiro', async () => {
  const other = await d.users.registerMerchant({ name: 'Loja Sem Conta', email: 'semconta@t.test', password: 'senha12345', personType: 'pf', document: '11144477735', responsibleName: 'Joao da Silva', phone: '31988887777' });
  await d.db.db().run("UPDATE merchants SET status = 'approved' WHERE id = ?", [other.merchantId]);
  const m = await d.db.db().first('SELECT * FROM merchants WHERE id = ?', [other.merchantId]);
  d.partners.setPixProviderForTests(fakePartner());
  await assert.rejects(
    d.payments.createPayment(m, { amountCents: 1000, customerName: 'Comprador Sem Conta', actor: { type: 'merchant' } }),
    /ainda não foi criada no parceiro/,
  );
});

test('criar subconta: sem confirmação do parceiro, fica pendente sem derrubar a aprovação', async () => {
  const pending = await d.users.registerMerchant({ name: 'Loja Pendente', email: 'pendente@t.test', password: 'senha12345', personType: 'pf', document: '11144477735', responsibleName: 'Maria Lima', phone: '31977776666' });
  const m = await d.db.db().first('SELECT * FROM merchants WHERE id = ?', [pending.merchantId]);
  d.partners.setPixProviderForTests(fakePartner({ subaccount: false, split: false, payout: false }));
  assert.equal(await d.provider.ensureProviderAccount(m), 'pending');
  const row = await d.db.db().first('SELECT status FROM provider_accounts WHERE merchant_id = ?', [m.id]);
  assert.equal(row.status, 'pending');
});

test('saque é bloqueado enquanto o parceiro não confirmou saque por Pix', async () => {
  d.partners.setPixProviderForTests(fakePartner({ subaccount: true, split: true, payout: false }));
  await assert.rejects(d.ledger.requestWithdrawal(merchant, 10000, 'chave@teste.com'), /aguardando a integração de saque/);
});

test('Efí: capacidades começam tudo desligadas e a criação de subconta não é simulada', async () => {
  const cfg = { clientId: 'x', clientSecret: 'y', pfx: Buffer.from('x'), passphrase: '', pixKey: 'k', sandbox: true };
  const efi = new d.efi.EfiProvider(cfg);
  assert.deepEqual(efi.capabilities, { subaccount: false, split: false, payout: false });
  await assert.rejects(efi.createSubaccount({}), /aguardando confirmação da Efí/);
  await assert.rejects(efi.payout({}), /aguardando confirmação da Efí/);
  await assert.rejects(efi.createCharge({ txid: 'a'.repeat(32), amountCents: 100, description: 'x', expiresInSeconds: 60 }), /aguardando confirmação da Efí/);
});

test('Efí: configuração vem só do ambiente e falta de variável não ativa o parceiro', () => {
  assert.equal(d.efi.efiConfigFromEnv({}), null);
  const cfg = d.efi.efiConfigFromEnv({ EFI_CLIENT_ID: 'id', EFI_CLIENT_SECRET: 's', EFI_CERT_P12_BASE64: Buffer.from('pfx').toString('base64'), EFI_PIX_KEY: 'chave' });
  assert.equal(cfg.sandbox, true);
  assert.equal(cfg.passphrase, '');
  assert.equal(cfg.pfx.toString(), 'pfx');
});

test('sem PIX_PROVIDER, nenhum parceiro é usado', () => {
  d.partners.setPixProviderForTests(undefined);
  assert.equal(d.partners.getPixProvider(), null);
});

test('Pix pago com a página fechada é confirmado mesmo depois do vencimento', async () => {
  const partner = partnerShared;
  d.partners.setPixProviderForTests(partner);
  const make = async (name: string) => (await d.payments.createPayment(merchant, { amountCents: 4200, customerName: name, actor: { type: 'merchant' } })).payment;
  const overdue = (id: string, at: string) => d.db.db().run('UPDATE payments SET expires_at = ? WHERE id = ?', [at, id]);
  const status = async (id: string) => (await d.db.db().first('SELECT status FROM payments WHERE id = ?', [id])).status;
  const hourAgo = new Date(Date.now() - 3_600_000).toISOString();

  const [paid, unpaid, wrong, silent, old] = [await make('Pago'), await make('Nao pago'), await make('Valor errado'), await make('Sem resposta'), await make('Antigo')];
  Object.assign(partner.charges.get(paid.pix_txid)!, { state: 'paid' });
  Object.assign(partner.charges.get(wrong.pix_txid)!, { state: 'paid', amountCents: 1 });
  partner.charges.delete(silent.pix_txid);
  partner.charges.delete(old.pix_txid);
  for (const p of [paid, unpaid, wrong, silent]) await overdue(p.id, hourAgo);
  await overdue(old.id, new Date(Date.now() - 3 * 86_400_000).toISOString());

  await d.payments.expireDuePayments();
  assert.equal(await status(paid.id), 'paid');
  assert.equal(await status(unpaid.id), 'expired');
  assert.equal(await status(wrong.id), 'pending', 'valor diferente fica para revisão');
  assert.equal(await status(silent.id), 'pending', 'sem resposta do parceiro, confere de novo depois');
  assert.equal(await status(old.id), 'expired');
});
