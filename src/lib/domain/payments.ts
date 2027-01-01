import QRCode from 'qrcode';
import { db } from '../db';
import { seal } from '../vault';
import { onProductPaymentPaid } from './products';
import { buildPixCode } from '../pix';
import { getPixProvider, pixProviderNamed, type ChargeStatus } from '../providers';
import { pixRouteOrThrow } from './pix-route';
import { assertProviderReady, newTxid } from './provider';
import { isValidDocument, phoneWithArea } from '../document';
import { AppError, addMinutes, appUrl, assertAmountCents, formatBRL, isValidEmail, newId, nowIso } from '../util';
import { allDone, runAfterResponse } from '../background';
import { audit } from './audit';
import { addLedgerEntry, getBalanceCents } from './ledger';
import { resolveTerms } from './terms';
import { getSettings } from './settings';
import { assertSafeWebhookUrl, emitEvent, savePostback } from './webhooks';
import { sendPurchaseToMeta } from './tracking';
import { notifyAdmins, notifyMerchantUsers, pushMessages } from './push';
import { deliverPurchase } from './delivery';
import { queueCustomerNotification } from './notifications';
import { revokeForPayment } from './students';
import { assertApproved } from './users';
import type { MerchantRow, PaymentRow, PaymentStatus } from '../types';

export function computeFeeCents(amountCents: number, feeBps: number, fixedFeeCents: number): number {
  const fee = Math.round((amountCents * feeBps) / 10_000) + fixedFeeCents;
  return Math.min(fee, amountCents);
}

/** Formato público de uma cobrança (API e webhooks). Valores em centavos. */
export function serializePayment(p: PaymentRow) {
  return {
    id: p.id,
    object: 'payment',
    status: p.status,
    method: p.method,
    amount_cents: p.amount_cents,
    fee_cents: p.fee_cents,
    net_cents: p.amount_cents - p.fee_cents,
    currency: p.currency,
    description: p.description,
    customer: {
      name: p.customer_name,
      email: p.customer_email,
      document: p.customer_document,
    },
    metadata: p.metadata ? JSON.parse(p.metadata) : {},
    payment_link_id: p.payment_link_id,
    pix: {
      txid: p.pix_txid,
      copy_paste_code: p.pix_code,
      expires_at: p.expires_at,
    },
    created_at: p.created_at,
    paid_at: p.paid_at,
    refunded_at: p.refunded_at,
    expires_at: p.expires_at,
  };
}

/** QR Code em PNG, com margem para a câmera ler em qualquer fundo: bot de Telegram e WhatsApp não mostra SVG. */
export const pixQrPng = (code: string): Promise<Buffer> => QRCode.toBuffer(code, { type: 'png', width: 600, margin: 3, errorCorrectionLevel: 'M' });

/** Uma cobrança só, com o QR Code pronto em SVG, em PNG e em endereço de imagem: a loja ou o bot mostra o Pix sem gerar nada. */
export async function serializePaymentWithQr(p: PaymentRow) {
  const data = serializePayment(p);
  const open = p.status === 'pending';
  const [svg, png] = open ? await Promise.all([QRCode.toString(p.pix_code, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }), pixQrPng(p.pix_code)]) : [null, null];
  return {
    ...data,
    pix: { ...data.pix, qr_code_svg: svg, qr_code_base64: png ? `data:image/png;base64,${png.toString('base64')}` : null, qr_code_url: open ? `${appUrl()}/pay/${p.id}/qr.png` : null },
  };
}

export interface CreatePaymentInput {
  amountCents: number;
  description?: string | null;
  customerName: string;
  customerEmail?: string | null;
  customerDocument?: string | null;
  metadata?: Record<string, string> | null;
  paymentLinkId?: string | null;
  idempotencyKey?: string | null;
  /** Endereço que recebe os avisos só desta cobrança (API, checkouts parceiros). */
  postbackUrl?: string | null;
  /** Loja conectada dona da cobrança. */
  storeId?: string | null;
  /**
   * Quando não há a quem pedir o e-mail, o CPF ou o celular que a rota escolhida exige (site da loja pela API, cobrança refeita),
   * a cobrança sai pela rota padrão. No checkout e no painel, quem preenche é avisado e a escolha da conta vale sempre.
   */
  keepSale?: boolean;
  actor: { type: 'api' | 'merchant' | 'public'; id?: string | null };
}

export async function createPayment(
  merchant: MerchantRow,
  input: CreatePaymentInput,
): Promise<{ payment: PaymentRow; created: boolean }> {
  assertApproved(merchant);

  if (input.idempotencyKey) {
    const existing = await db().first<PaymentRow>(
      'SELECT * FROM payments WHERE merchant_id = ? AND idempotency_key = ?',
      [merchant.id, input.idempotencyKey],
    );
    if (existing) return { payment: existing, created: false };
  }

  assertAmountCents(input.amountCents);
  const customerName = input.customerName.trim();
  if (customerName.length < 2 || customerName.length > 120) {
    throw new AppError('Informe o nome do comprador.', 400, 'invalid_customer');
  }
  const email = input.customerEmail?.trim().toLowerCase() || null;
  if (email && !isValidEmail(email)) throw new AppError('E-mail do comprador inválido.', 400, 'invalid_customer');

  const postbackUrl = input.postbackUrl ? assertSafeWebhookUrl(input.postbackUrl) : null;
  const customerDocument = input.customerDocument?.replace(/\D/g, '') || null;
  const payerKnown = !!email && isValidDocument(customerDocument);
  const phone = phoneWithArea(input.metadata?.phone);
  // Em produção cada consulta ao banco é uma chamada HTTP: o que não depende um do outro vai junto.
  // Sem parceiro: chave Pix estática da plataforma. Com parceiro: cobrança criada na rota que a conta escolheu.
  const [settings, terms, provider] = await Promise.all([getSettings(), resolveTerms(merchant.id, 'pix'), pixRouteOrThrow(merchant.id, input.keepSale ? { payer: !payerKnown, phone: !phone } : undefined)]);
  if (provider?.needsPayer) {
    if (!email) throw new AppError('Informe o e-mail do comprador.', 400, 'invalid_customer');
    if (!isValidDocument(customerDocument)) throw new AppError('Informe um CPF ou CNPJ válido do comprador.', 400, 'invalid_customer');
  }
  if (provider?.needsPhone && !phone) throw new AppError('Informe o celular do comprador, com DDD.', 400, 'invalid_customer');

  const subaccountRef = provider ? await assertProviderReady(merchant.id, provider) : null;
  const id = newId('pay');
  const now = nowIso();
  let expiresAt = addMinutes(settings.paymentTtlMinutes);
  const txid = provider ? newTxid() : id.replace(/_/g, '').slice(0, 25);
  let pixCode: string;
  let providerChargeId: string | null = null;
  if (provider) {
    const charge = await provider.createCharge({
      txid,
      amountCents: input.amountCents,
      description: input.description?.trim() || `Cobrança ${id}`,
      expiresInSeconds: settings.paymentTtlMinutes * 60,
      subaccountRef,
      payer: { name: customerName, email, document: customerDocument, phone },
    });
    pixCode = charge.copyPaste;
    if (charge.expiresAt) expiresAt = charge.expiresAt;
    providerChargeId = charge.providerChargeId;
  } else {
    pixCode = buildPixCode({
      key: settings.pixKey,
      merchantName: merchant.brand_name,
      city: settings.pixCity,
      amountCents: input.amountCents,
      txid,
      description: input.description,
    });
  }
  const fee = computeFeeCents(input.amountCents, terms.feeBps, terms.fixedFeeCents);

  let payment: PaymentRow;
  try {
    payment = (await db().first<PaymentRow>(
      `INSERT INTO payments (id, merchant_id, payment_link_id, status, method, amount_cents, fee_cents, currency,
         description, customer_name, customer_email, customer_document, metadata, pix_txid, pix_code,
         idempotency_key, expires_at, created_at, updated_at)
       VALUES (?, ?, ?, 'pending', 'pix', ?, ?, 'BRL', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      [
        id,
        merchant.id,
        input.paymentLinkId ?? null,
        input.amountCents,
        fee,
        input.description?.trim() || null,
        customerName,
        email,
        seal(customerDocument, 'customer_document'),
        seal(input.metadata ? JSON.stringify(input.metadata) : null, 'metadata'),
        txid,
        pixCode,
        input.idempotencyKey ?? null,
        expiresAt,
        now,
        now,
      ],
    ))!;
  } catch (err) {
    // Corrida em requisições com a mesma Idempotency-Key: devolve a cobrança já criada.
    if (input.idempotencyKey) {
      const existing = await db().first<PaymentRow>(
        'SELECT * FROM payments WHERE merchant_id = ? AND idempotency_key = ?',
        [merchant.id, input.idempotencyKey],
      );
      if (existing) return { payment: existing, created: false };
    }
    throw err;
  }

  if (provider && providerChargeId) {
    await db().run(
      'INSERT INTO payment_provider_refs (payment_id, provider, provider_charge_id, created_at) VALUES (?, ?, ?, ?)',
      [id, provider.name, providerChargeId, nowIso()],
    );
  }

  await Promise.all([
    postbackUrl ? savePostback(id, merchant.id, postbackUrl) : null,
    input.storeId ? db().run('INSERT INTO checkout_store_payments (payment_id, store_id) VALUES (?, ?)', [id, input.storeId]) : null,
  ]);
  // O comprador recebe o Pix sem esperar registro, webhooks e avisos.
  await runAfterResponse(() =>
    allDone([
      audit({
        merchantId: merchant.id,
        actorType: input.actor.type === 'api' ? 'api' : input.actor.type === 'public' ? 'public' : 'merchant',
        actorId: input.actor.id ?? null,
        action: 'payment.created',
        target: id,
        details: { amountCents: input.amountCents },
      }),
      emitEvent(merchant.id, 'payment.created', serializePayment(payment), id),
      notifyMerchantUsers(merchant.id, pushMessages.paymentPending(payment)),
    ]),
  );
  return { payment, created: true };
}

const ofStore = (storeId: string | null | undefined, id = 'id') => (storeId ? { sql: ` AND ${id} IN (SELECT payment_id FROM checkout_store_payments WHERE store_id = ?)`, params: [storeId] } : { sql: '', params: [] });

export async function getPaymentForMerchant(merchantId: string, paymentId: string, storeId?: string | null): Promise<PaymentRow | null> {
  const s = ofStore(storeId);
  const row = await db().first<PaymentRow>(`SELECT * FROM payments WHERE id = ? AND merchant_id = ?${s.sql}`, [paymentId, merchantId, ...s.params]);
  if (!row) return null;
  return maybeExpire(row);
}

/** Cobrança para a API: a pendente é conferida no parceiro, então a loja recebe a situação de agora. */
export async function getPaymentForMerchantChecked(merchantId: string, paymentId: string, storeId?: string | null): Promise<PaymentRow | null> {
  const s = ofStore(storeId);
  const own = await db().first<{ id: string }>(`SELECT id FROM payments WHERE id = ? AND merchant_id = ?${s.sql}`, [paymentId, merchantId, ...s.params]);
  return own ? getPaymentChecked(own.id) : null;
}

/** Cobrança para a página de pagamento, conferida no parceiro. A recém-criada ainda não pode ter sido paga: aparece na hora. */
export async function getPaymentChecked(paymentId: string): Promise<PaymentRow | null> {
  const row = await db().first<PaymentRow>('SELECT * FROM payments WHERE id = ?', [paymentId]);
  if (!row) return null;
  const fresh = Date.now() - Date.parse(row.created_at) < 8_000;
  if (row.status !== 'pending' || fresh || !getPixProvider()) return maybeExpire(row);
  if (row.expires_at < nowIso()) return maybeExpire(row);
  await checkProviderPayment(paymentId);
  return (await db().first<PaymentRow>('SELECT * FROM payments WHERE id = ?', [paymentId])) ?? row;
}

async function maybeExpire(row: PaymentRow): Promise<PaymentRow> {
  if (row.status === 'pending' && row.expires_at < nowIso()) {
    await settleOverdue(row.id);
    return (await db().first<PaymentRow>('SELECT * FROM payments WHERE id = ?', [row.id])) ?? row;
  }
  return row;
}

/**
 * Cobrança vencida: antes de expirar, pergunta ao parceiro se ela foi paga. O comprador costuma pagar no app do banco
 * e fechar a página, então a venda pode estar paga sem que ninguém tenha conferido.
 * Sem resposta do parceiro, continua pendente e é conferida de novo; depois de 2 dias, expira.
 */
async function settleOverdue(paymentId: string): Promise<void> {
  const ref = await db().first<{ provider: string; provider_charge_id: string; amount_cents: number; expires_at: string }>(
    `SELECT r.provider, r.provider_charge_id, p.amount_cents, p.expires_at
       FROM payment_provider_refs r JOIN payments p ON p.id = r.payment_id WHERE r.payment_id = ?`,
    [paymentId],
  );
  const provider = ref ? pixProviderNamed(ref.provider) : null;
  if (provider && ref) {
    try {
      const st = await provider.getCharge(ref.provider_charge_id);
      if (st.state === 'paid') {
        // Valor divergente: revisão manual, nem baixa nem expira sozinha.
        await settlePaid({ ...ref, payment_id: paymentId }, st);
        return;
      }
    } catch (err) {
      await checkFailed(ref.provider, paymentId, err);
      if (Date.now() - Date.parse(ref.expires_at) < 2 * 86_400_000) return;
    }
  }
  await expirePayment(paymentId);
}

export async function expirePayment(paymentId: string): Promise<void> {
  const result = await db().run(
    `UPDATE payments SET status = 'expired', updated_at = ? WHERE id = ? AND status = 'pending'`,
    [nowIso(), paymentId],
  );
  if (result.changes === 0) return;
  const p = (await db().first<PaymentRow>('SELECT * FROM payments WHERE id = ?', [paymentId]))!;
  await audit({ merchantId: p.merchant_id, actorType: 'system', action: 'payment.expired', target: p.id });
  await emitEvent(p.merchant_id, 'payment.expired', serializePayment(p), p.id);
  await notifyCustomer(p.merchant_id, p, 'payment_expired');
}

/** Confirma o pagamento de uma cobrança pendente. Idempotente. */
export async function markPaid(paymentId: string, source: 'simulation' | 'provider'): Promise<boolean> {
  const p = await db().first<PaymentRow>('SELECT * FROM payments WHERE id = ?', [paymentId]);
  if (!p || p.status !== 'pending') return false;
  // Quando o parceiro confirma o dinheiro, o prazo não importa: a conferência pode chegar depois do vencimento.
  if (source === 'simulation' && p.expires_at < nowIso()) {
    await expirePayment(p.id);
    return false;
  }

  const netDesc = `Cobrança ${p.id}`;
  await addLedgerEntry(p.merchant_id, 'payment', p.id, p.amount_cents, netDesc);
  await addLedgerEntry(p.merchant_id, 'fee', p.id, -p.fee_cents, `Taxa ${p.id}`);

  const now = nowIso();
  const result = await db().run(
    `UPDATE payments SET status = 'paid', paid_at = ?, updated_at = ? WHERE id = ? AND status = 'pending'`,
    [now, now, p.id],
  );
  if (result.changes === 0) return false;
  await onProductPaymentPaid(p.payment_link_id, p.id);

  // Prazo de liberação: o líquido só entra no saldo disponível depois de N dias.
  const terms = await resolveTerms(p.merchant_id, 'pix');
  if (terms.releaseDays > 0) {
    const availableAt = new Date(Date.now() + terms.releaseDays * 86_400_000).toISOString();
    await db().run(
      'INSERT OR IGNORE INTO payment_releases (payment_id, merchant_id, net_cents, available_at) VALUES (?, ?, ?, ?)',
      [p.id, p.merchant_id, p.amount_cents - p.fee_cents, availableAt],
    );
  }

  const updated = (await db().first<PaymentRow>('SELECT * FROM payments WHERE id = ?', [p.id]))!;
  await audit({
    merchantId: p.merchant_id,
    actorType: 'system',
    action: 'payment.paid',
    target: p.id,
    details: { source },
  });
  // A confirmação aparece na hora para o comprador; os avisos saem em seguida.
  await runAfterResponse(() =>
    allDone([
      emitEvent(p.merchant_id, 'payment.paid', serializePayment(updated), p.id),
      sendPurchaseToMeta(p.id),
      notifyMerchantUsers(p.merchant_id, pushMessages.paymentApproved(updated)),
      notifyCustomer(p.merchant_id, updated, 'payment_paid'),
    ]),
  );
  return true;
}

type ProviderRef = { payment_id: string; provider: string; provider_charge_id: string; amount_cents: number; status?: string };

/** O parceiro diz que recebeu. Valor igual: dá baixa. Diferente: não dá baixa sozinho, mas a equipe fica sabendo na hora. */
async function settlePaid(r: ProviderRef, st: ChargeStatus): Promise<boolean> {
  if (st.amountCents === r.amount_cents) {
    // Venceu aqui, mas a adquirente recebeu: volta a pendente para receber a baixa.
    if (r.status === 'expired') await db().run(`UPDATE payments SET status = 'pending', updated_at = ? WHERE id = ? AND status = 'expired'`, [nowIso(), r.payment_id]);
    return markPaid(r.payment_id, 'provider');
  }
  await alertOnce('payment.amount_mismatch', r.payment_id, { provider: r.provider, expected: r.amount_cents, received: st.amountCents ?? null }, {
    title: 'Pix pago com valor diferente',
    body: `Cobrança de ${formatBRL(r.amount_cents)}, recebido ${st.amountCents === undefined ? 'sem valor informado' : formatBRL(st.amountCents)}. Confira na adquirente.`,
  });
  return false;
}

/** A consulta ao parceiro falhou. A cobrança segue pendente e é conferida de novo, mas a falha nunca passa em silêncio. */
async function checkFailed(provider: string, paymentId: string, err: unknown): Promise<void> {
  const reason = err instanceof Error ? err.message.slice(0, 200) : 'erro desconhecido';
  console.error(`Conferência do Pix falhou (${provider}, ${paymentId}): ${reason}`);
  await alertOnce('provider.check_failed', provider, { payment: paymentId, reason }, {
    title: 'Conferência de Pix com falha',
    body: 'Uma adquirente não respondeu à conferência dos pagamentos. Veja em Auditoria.',
  });
}

/** Registra e avisa a equipe no máximo uma vez por hora para o mesmo alvo. Nunca atrapalha a conferência das outras cobranças. */
async function alertOnce(action: string, target: string, details: Record<string, unknown>, push: { title: string; body: string }): Promise<void> {
  try {
    if (await db().first('SELECT id FROM audit_logs WHERE action = ? AND target = ? AND created_at > ? LIMIT 1', [action, target, addMinutes(-60)])) return;
    console.error(`${push.title}:`, target, JSON.stringify(details));
    await audit({ merchantId: null, actorType: 'system', action, target, details });
    await notifyAdmins({ ...push, url: '/login/hub/auditoria?ver=tudo', tag: `${action}:${target}` });
  } catch (err) {
    console.error('Alerta de pagamento não registrado', err instanceof Error ? err.message : '');
  }
}

/**
 * Conferência imediata de uma cobrança no parceiro (usada pela página de pagamento enquanto o comprador espera).
 * Não depende do cron nem de webhook. Falha na consulta não quebra a página: o cron confere depois.
 */
export async function checkProviderPayment(paymentId: string): Promise<boolean> {
  const r = await db().first<{ provider: string; provider_charge_id: string; amount_cents: number; status: string }>(
    `SELECT r.provider, r.provider_charge_id, p.amount_cents, p.status
       FROM payment_provider_refs r JOIN payments p ON p.id = r.payment_id
      WHERE r.payment_id = ?`,
    [paymentId],
  );
  const provider = r ? pixProviderNamed(r.provider) : null;
  if (!provider || !r || r.status !== 'pending') return false;
  try {
    const st = await provider.getCharge(r.provider_charge_id);
    if (st.state === 'paid') return await settlePaid({ ...r, payment_id: paymentId }, st);
    if (st.state === 'expired' || st.state === 'cancelled') await expirePayment(paymentId);
  } catch (err) {
    await checkFailed(r.provider, paymentId, err);
  }
  return false;
}

/**
 * O parceiro avisou que uma cobrança mudou. O aviso só dispara a conferência: a baixa vem da consulta a ele.
 * Vale também para a cobrança que já venceu aqui e foi paga depois. Devolve `false` se a cobrança não é daqui.
 */
export async function confirmProviderCharge(providerName: string, chargeId: string): Promise<boolean> {
  const r = await db().first<{ payment_id: string; amount_cents: number; status: PaymentStatus }>(
    `SELECT r.payment_id, p.amount_cents, p.status
       FROM payment_provider_refs r JOIN payments p ON p.id = r.payment_id
      WHERE r.provider = ? AND r.provider_charge_id = ?`,
    [providerName, chargeId],
  );
  if (!r) return false;
  if (r.status !== 'pending' && r.status !== 'expired') return true;
  const provider = pixProviderNamed(providerName);
  if (!provider) throw new Error(`Parceiro ${providerName} sem configuração`);
  const st = await provider.getCharge(chargeId, true);
  if (st.state === 'paid') {
    await settlePaid({ ...r, provider: providerName, provider_charge_id: chargeId }, st);
  } else if (r.status === 'pending' && (st.state === 'expired' || st.state === 'cancelled')) {
    await expirePayment(r.payment_id);
  }
  return true;
}

/** Estorno ou contestação avisados pelo parceiro: ficam no histórico para a equipe tratar. Não mexe no saldo sozinho. */
export async function recordProviderDispute(providerName: string, chargeId: string, event: string): Promise<void> {
  const r = await db().first<{ payment_id: string; merchant_id: string }>(
    `SELECT r.payment_id, p.merchant_id FROM payment_provider_refs r JOIN payments p ON p.id = r.payment_id
      WHERE r.provider = ? AND r.provider_charge_id = ?`,
    [providerName, chargeId],
  );
  if (r) await audit({ merchantId: r.merchant_id, actorType: 'system', action: 'payment.dispute', target: r.payment_id, details: { provider: providerName, event } });
}

/** Consultas ao mesmo tempo: uma adquirente lenta não segura a fila inteira. */
const AT_ONCE = 6;

/**
 * Confirma no parceiro as cobranças pendentes criadas por ele. Não depende de webhook: consulta a cobrança.
 * Só marca como paga quando o valor recebido é igual ao da cobrança.
 * Quem acabou de gerar o Pix costuma pagar em minutos, então dois terços do limite vão para as mais novas.
 * O resto é sorteado entre as outras: com muitas pendentes, todas são conferidas ao longo das chamadas.
 */
export async function reconcileProviderPayments(limit = 100): Promise<{ checked: number; paid: number; expired: number; failed: number }> {
  const pick = (where: string, order: string, params: unknown[]) =>
    db().all<ProviderRef>(
      `SELECT r.payment_id, r.provider, r.provider_charge_id, p.amount_cents, p.status
         FROM payment_provider_refs r JOIN payments p ON p.id = r.payment_id
        WHERE ${where} ORDER BY ${order} LIMIT ?`,
      params,
    );
  const [newest, late, others] = await Promise.all([
    pick(`p.status = 'pending'`, 'p.created_at DESC', [Math.ceil((limit * 2) / 3)]),
    // A adquirente pode demorar a registrar: as vencidas do último dia ainda são conferidas.
    pick(`p.status = 'expired' AND p.expires_at > ?`, 'RANDOM()', [addMinutes(-24 * 60), Math.floor(limit / 8)]),
    pick(`p.status = 'pending'`, 'RANDOM()', [limit]),
  ]);
  const queue = [...new Map([...newest, ...late, ...others].map((r) => [r.payment_id, r])).values()].slice(0, limit);
  const done = { checked: queue.length, paid: 0, expired: 0, failed: 0 };
  const answers: Record<string, number> = {};
  const work = async () => {
    for (let r = queue.shift(); r; r = queue.shift()) {
      // Uma cobrança com erro na consulta não pode travar as demais.
      try {
        const provider = pixProviderNamed(r.provider);
        if (!provider) throw new Error('Parceiro sem configuração');
        const st = await provider.getCharge(r.provider_charge_id);
        const answer = `${r.provider} ${st.state}`;
        answers[answer] = (answers[answer] ?? 0) + 1;
        if (st.state === 'paid') {
          if (await settlePaid(r, st)) done.paid++;
        } else if (r.status === 'pending' && (st.state === 'expired' || st.state === 'cancelled')) {
          await expirePayment(r.payment_id);
          done.expired++;
        }
      } catch (err) {
        done.failed++;
        await checkFailed(r.provider, r.payment_id, err);
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  if (done.checked) console.log('Pix conferidos na adquirente:', JSON.stringify({ ...answers, falhas: done.failed }));
  return done;
}

export async function refundPayment(merchant: MerchantRow, paymentId: string, actor: { type: 'api' | 'merchant'; id?: string | null }) {
  assertApproved(merchant);
  const p = await getPaymentForMerchant(merchant.id, paymentId);
  if (!p) throw new AppError('Cobrança não encontrada.', 404, 'not_found');
  if (p.status !== 'paid') throw new AppError('Somente cobranças pagas podem ser reembolsadas.', 409, 'invalid_state');

  const balance = await getBalanceCents(merchant.id);
  if (balance < p.amount_cents) {
    throw new AppError('Saldo disponível insuficiente para reembolsar esta cobrança.', 409, 'insufficient_balance');
  }

  await addLedgerEntry(merchant.id, 'refund', p.id, -p.amount_cents, `Reembolso ${p.id}`);
  const now = nowIso();
  const result = await db().run(
    `UPDATE payments SET status = 'refunded', refunded_at = ?, updated_at = ? WHERE id = ? AND status = 'paid'`,
    [now, now, p.id],
  );
  if (result.changes === 0) throw new AppError('A cobrança foi alterada por outra ação.', 409, 'conflict');

  await revokeForPayment(p);
  const updated = (await db().first<PaymentRow>('SELECT * FROM payments WHERE id = ?', [p.id]))!;
  await audit({ merchantId: merchant.id, actorType: actor.type === 'api' ? 'api' : 'merchant', actorId: actor.id ?? null, action: 'payment.refunded', target: p.id });
  await emitEvent(merchant.id, 'payment.refunded', serializePayment(updated), p.id);
  return updated;
}

export interface PaymentFilter {
  status?: PaymentStatus | '';
  search?: string;
  merchantId?: string;
  storeId?: string | null;
  limit?: number;
  offset?: number;
  createdFrom?: string; // ISO
  createdTo?: string; // ISO
}

function paymentWhere(filter: PaymentFilter): { sql: string; params: unknown[] } {
  const where: string[] = [];
  const params: unknown[] = [];
  if (filter.merchantId) {
    where.push('merchant_id = ?');
    params.push(filter.merchantId);
  }
  if (filter.storeId) {
    where.push('id IN (SELECT payment_id FROM checkout_store_payments WHERE store_id = ?)');
    params.push(filter.storeId);
  }
  if (filter.status) {
    where.push('status = ?');
    params.push(filter.status);
  }
  if (filter.createdFrom) {
    where.push('created_at >= ?');
    params.push(filter.createdFrom);
  }
  if (filter.createdTo) {
    where.push('created_at <= ?');
    params.push(filter.createdTo);
  }
  if (filter.search?.trim()) {
    where.push('(customer_name LIKE ? OR customer_email LIKE ? OR id LIKE ?)');
    const like = `%${filter.search.trim()}%`;
    params.push(like, like, like);
  }
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

export async function listPayments(filter: PaymentFilter): Promise<PaymentRow[]> {
  const w = paymentWhere(filter);
  return db().all<PaymentRow>(`SELECT * FROM payments ${w.sql} ORDER BY created_at DESC, id LIMIT ? OFFSET ?`, [
    ...w.params,
    Math.min(filter.limit ?? 100, 500),
    Math.max(0, filter.offset ?? 0),
  ]);
}

export type PaymentTotals = Record<PaymentStatus, { count: number; amountCents: number; feeCents: number }>;

/** Quantidade e valores por status, com os mesmos filtros da lista (menos o de status), em uma consulta só. */
export async function paymentTotals(filter: Omit<PaymentFilter, 'status' | 'limit' | 'offset'>): Promise<PaymentTotals> {
  const w = paymentWhere(filter);
  const rows = await db().all<{ status: PaymentStatus; n: number; amount: number; fee: number }>(
    `SELECT status, COUNT(*) AS n, SUM(amount_cents) AS amount, SUM(fee_cents) AS fee FROM payments ${w.sql} GROUP BY status`,
    w.params,
  );
  const zero = () => ({ count: 0, amountCents: 0, feeCents: 0 });
  const out: PaymentTotals = { pending: zero(), paid: zero(), expired: zero(), refunded: zero() };
  for (const r of rows) out[r.status] = { count: r.n, amountCents: r.amount, feeCents: r.fee };
  return out;
}

export interface WeekDay {
  day: string;
  label: string;
  weekday: string;
  cents: number;
  count: number;
  /** O mesmo dia da semana anterior, só até a hora de agora no caso de hoje. */
  prevCents: number;
}

export interface MerchantStats {
  paidCents: number;
  paidCount: number;
  pendingCount: number;
  totalCount: number;
  conversionPct: number;
  /** Últimos 7 dias, do mais antigo para hoje, no horário de Brasília. */
  daily: WeekDay[];
}

const DAY_MS = 86_400_000;
const SAO_PAULO_DAY = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

/** Soma as vendas pagas por dia (horário de Brasília) e as dos 7 dias anteriores, cortadas na mesma hora para a comparação ser justa. */
export function weekOfSales(sales: { paid_at: string; amount_cents: number }[], now = Date.now()): WeekDay[] {
  const weekAgo = now - 7 * DAY_MS;
  const days: WeekDay[] = [];
  const slot = new Map<string, WeekDay>();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now - i * DAY_MS);
    const day: WeekDay = {
      day: SAO_PAULO_DAY(d),
      label: d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' }),
      weekday: d.toLocaleDateString('pt-BR', { weekday: 'long', timeZone: 'America/Sao_Paulo' }).replace('-feira', ''),
      cents: 0,
      count: 0,
      prevCents: 0,
    };
    days.push(day);
    slot.set(day.day, day);
    slot.set(SAO_PAULO_DAY(new Date(d.getTime() - 7 * DAY_MS)), day);
  }
  for (const sale of sales) {
    const at = new Date(sale.paid_at);
    const key = SAO_PAULO_DAY(at);
    const day = slot.get(key);
    if (!day) continue;
    if (key === day.day) {
      day.cents += Number(sale.amount_cents);
      day.count += 1;
    } else if (at.getTime() <= weekAgo) {
      day.prevCents += Number(sale.amount_cents);
    }
  }
  return days;
}

export async function getMerchantStats(merchantId: string): Promise<MerchantStats> {
  const since = new Date(Date.now() - 14 * DAY_MS).toISOString();
  // As duas consultas são independentes: rodam juntas.
  const [rows, recent] = await Promise.all([
    db().all<{ status: string; c: number; s: number }>(
      'SELECT status, COUNT(*) AS c, COALESCE(SUM(amount_cents), 0) AS s FROM payments WHERE merchant_id = ? GROUP BY status',
      [merchantId],
    ),
    // Reembolsada fica de fora, como em "Recebido (pago)".
    db().all<{ paid_at: string; amount_cents: number }>(
      `SELECT paid_at, amount_cents FROM payments WHERE merchant_id = ? AND status = 'paid' AND paid_at >= ?`,
      [merchantId, since],
    ),
  ]);
  const by = Object.fromEntries(rows.map((r) => [r.status, r]));
  const paidCount = Number(by.paid?.c ?? 0) + Number(by.refunded?.c ?? 0);
  const totalCount = rows.reduce((acc, r) => acc + Number(r.c), 0);

  return {
    paidCents: Number(by.paid?.s ?? 0),
    paidCount,
    pendingCount: Number(by.pending?.c ?? 0),
    totalCount,
    conversionPct: totalCount ? (paidCount / totalCount) * 100 : 0,
    daily: weekOfSales(recent),
  };
}

export async function expireDuePayments(limit = 200): Promise<number> {
  const due = await db().all<{ id: string }>(
    `SELECT id FROM payments WHERE status = 'pending' AND expires_at < ? ORDER BY expires_at LIMIT ?`,
    [nowIso(), limit],
  );
  for (const d of due) await settleOverdue(d.id);
  return due.length;
}

async function notifyCustomer(merchantId: string, p: PaymentRow, kind: 'payment_paid' | 'payment_expired'): Promise<void> {
  const merchant = await db().first<MerchantRow>('SELECT * FROM merchants WHERE id = ?', [merchantId]);
  if (!merchant) return;
  // O e-mail de acesso já traz os dados da compra: nesse caso, o recibo não sai repetido.
  if (kind === 'payment_paid' && (await deliverPurchase(merchant, p))) return;
  await queueCustomerNotification(merchant, p, kind);
}
