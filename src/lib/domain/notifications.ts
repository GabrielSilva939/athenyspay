import { db } from '../db';
import { newId, nowIso } from '../util';
import { emailProviderStatus, escapeHtml, sendEmail } from '../email';
import { renderEmail } from '../email-template';
import { accessLink } from './students';
import type { MerchantRow, PaymentRow } from '../types';

export type NotificationSettings = { merchant_id: string; email_paid: number; email_expired: number; updated_at: string };
export type OutboxRow = {
  id: string;
  kind: string;
  to_email: string;
  subject: string;
  status: 'queued' | 'sent' | 'failed';
  attempts: number;
  last_error: string | null;
  payment_id: string | null;
  created_at: string;
  sent_at: string | null;
};

const MAX_ATTEMPTS = 5;
/** Tempo reservado para um envio em andamento; a cada falha, a espera dobra. */
const CLAIM_MS = 60_000;
/** Trocado pelo link de entrada na hora do envio: a fila nunca guarda um link que abre a área do aluno. */
const ACCESS_LINK = /\{\{entrar:(stu_[a-f0-9]+):(prd_[a-f0-9]+)\}\}/;

export const accessLinkMark = (studentId: string, productId: string) => `{{entrar:${studentId}:${productId}}}`;

export async function getNotificationSettings(merchantId: string): Promise<{ emailPaid: boolean; emailExpired: boolean }> {
  const row = await db().first<NotificationSettings>('SELECT * FROM notification_settings WHERE merchant_id = ?', [merchantId]);
  return { emailPaid: row ? row.email_paid === 1 : true, emailExpired: row ? row.email_expired === 1 : false };
}

export async function saveNotificationSettings(merchantId: string, emailPaid: boolean, emailExpired: boolean): Promise<void> {
  await db().run(
    `INSERT INTO notification_settings (merchant_id, email_paid, email_expired, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(merchant_id) DO UPDATE SET email_paid = excluded.email_paid, email_expired = excluded.email_expired, updated_at = excluded.updated_at`,
    [merchantId, emailPaid ? 1 : 0, emailExpired ? 1 : 0, nowIso()],
  );
}

function money(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function buildMessage(kind: 'payment_paid' | 'payment_expired', merchant: MerchantRow, p: PaymentRow) {
  const brand = merchant.brand_name || 'Loja';
  const link = `${(process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '')}/pay/${p.id}`;
  const amount = money(p.amount_cents);
  const first = p.customer_name.trim().split(' ')[0];
  const facts: [string, string][] = [['Descrição', p.description ?? 'Pagamento'], ['Valor', amount]];
  if (kind === 'payment_paid') {
    return {
      subject: `Pagamento confirmado: ${amount}`,
      ...renderEmail({ brand, title: 'Pagamento confirmado', paragraphs: [`Olá, ${first}. Recebemos o seu pagamento para ${brand}.`], facts, button: { label: 'Ver o pedido', url: link }, notes: ['Guarde este e-mail como comprovante.', 'Pagamento processado pela Athenys Pay.'] }),
    };
  }
  return {
    subject: `Seu Pix venceu: ${amount}`,
    ...renderEmail({ brand, title: 'Seu Pix venceu', paragraphs: [`Olá, ${first}. O Pix para ${brand} venceu sem pagamento. Se ainda quiser pagar, abra a cobrança ou peça um novo código ao vendedor.`], facts, button: { label: 'Ver a cobrança', url: link } }),
  };
}

export type OutboxInput = { merchantId: string; paymentId: string | null; kind: string; to: string; subject: string; html: string; text: string };

export async function queueEmail(m: OutboxInput): Promise<string> {
  const id = newId('eml');
  await db().run(
    `INSERT INTO email_outbox (id, merchant_id, payment_id, kind, to_email, subject, body_html, body_text, status, attempts, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', 0, ?)`,
    [id, m.merchantId, m.paymentId, m.kind, m.to, m.subject, m.html, m.text, nowIso()],
  );
  return id;
}

/** Enfileira o recibo (ou o aviso de Pix vencido) e tenta enviar na hora. Nunca lança erro: não pode atrapalhar o fluxo de pagamento. */
export async function queueCustomerNotification(merchant: MerchantRow, p: PaymentRow, kind: 'payment_paid' | 'payment_expired'): Promise<void> {
  try {
    if (!p.customer_email) return;
    const settings = await getNotificationSettings(merchant.id);
    if (kind === 'payment_paid' && !settings.emailPaid) return;
    if (kind === 'payment_expired' && !settings.emailExpired) return;
    const msg = buildMessage(kind, merchant, p);
    await sendQueued(await queueEmail({ merchantId: merchant.id, paymentId: p.id, kind, to: p.customer_email, ...msg }));
  } catch (err) {
    console.error('[notifications] falha ao enfileirar e-mail', err);
  }
}

type QueuedRow = OutboxRow & { body_html: string; body_text: string; brand_name: string | null; support_email: string | null };

const QUEUED = `SELECT o.*, m.brand_name,
         (SELECT ps.support_email FROM payments p
            JOIN product_settings ps ON ps.product_id = COALESCE(
              (SELECT id FROM products WHERE link_id = p.payment_link_id),
              (SELECT product_id FROM product_offers WHERE link_id = p.payment_link_id))
           WHERE p.id = o.payment_id) AS support_email
    FROM email_outbox o JOIN merchants m ON m.id = o.merchant_id
    LEFT JOIN email_claims c ON c.email_id = o.id
   WHERE o.status = 'queued' AND o.attempts < ${MAX_ATTEMPTS} AND (c.until IS NULL OR c.until <= ?)`;

/**
 * Envia um e-mail da fila. Antes, reserva o envio: o pagamento, o painel e o cron podem chegar juntos
 * no mesmo e-mail, e o comprador só pode receber um.
 */
async function deliverQueued(m: QueuedRow, send: typeof sendEmail): Promise<boolean> {
  const until = new Date(Date.now() + CLAIM_MS * 2 ** m.attempts).toISOString();
  const claim = await db().run(
    `INSERT INTO email_claims (email_id, until) VALUES (?, ?)
     ON CONFLICT(email_id) DO UPDATE SET until = excluded.until WHERE email_claims.until <= ?`,
    [m.id, until, nowIso()],
  );
  if (!claim.changes) return false;
  let html = m.body_html;
  let text = m.body_text;
  const mark = html.match(ACCESS_LINK);
  if (mark) {
    const link = await accessLink(mark[1], mark[2]);
    html = html.replaceAll(mark[0], escapeHtml(link));
    text = text.replaceAll(mark[0], link);
  }
  const r = await send({ to: m.to_email, subject: m.subject, html, text, fromName: m.brand_name, replyTo: m.support_email });
  if (r.ok) {
    await db().run("UPDATE email_outbox SET status = 'sent', attempts = attempts + 1, sent_at = ?, last_error = NULL WHERE id = ?", [nowIso(), m.id]);
    return true;
  }
  const attempts = m.attempts + 1;
  await db().run('UPDATE email_outbox SET attempts = ?, last_error = ?, status = ? WHERE id = ?', [attempts, r.error, attempts >= MAX_ATTEMPTS ? 'failed' : 'queued', m.id]);
  return false;
}

/** Tenta enviar agora um e-mail que acabou de entrar na fila. Sem provedor, ele espera na fila. */
export async function sendQueued(id: string, send: typeof sendEmail = sendEmail): Promise<boolean> {
  if (send === sendEmail && !emailProviderStatus().configured) return false;
  const row = await db().first<QueuedRow>(`${QUEUED} AND o.id = ?`, [nowIso(), id]);
  return row ? deliverQueued(row, send) : false;
}

/** Envia os e-mails pendentes. Sem provedor configurado, não faz nada (ficam na fila). */
export async function processOutbox(limit = 50, send: typeof sendEmail = sendEmail): Promise<{ sent: number; failed: number }> {
  if (send === sendEmail && !emailProviderStatus().configured) return { sent: 0, failed: 0 };
  const due = await db().all<QueuedRow>(`${QUEUED} ORDER BY o.created_at LIMIT ?`, [nowIso(), limit]);
  let sent = 0;
  for (const m of due) if (await deliverQueued(m, send)) sent++;
  return { sent, failed: due.length - sent };
}

/** E-mails de uma cobrança, do mais novo para o mais antigo. */
export async function listPaymentEmails(merchantId: string, paymentId: string): Promise<OutboxRow[]> {
  return db().all<OutboxRow>(
    'SELECT id, kind, to_email, subject, status, attempts, last_error, payment_id, created_at, sent_at FROM email_outbox WHERE merchant_id = ? AND payment_id = ? ORDER BY created_at DESC',
    [merchantId, paymentId],
  );
}

export async function listOutbox(merchantId: string, limit = 50): Promise<OutboxRow[]> {
  return db().all<OutboxRow>(
    'SELECT id, kind, to_email, subject, status, attempts, last_error, payment_id, created_at, sent_at FROM email_outbox WHERE merchant_id = ? ORDER BY created_at DESC LIMIT ?',
    [merchantId, Math.min(Math.max(limit, 1), 200)],
  );
}

export async function outboxCounts(merchantId: string): Promise<{ queued: number; sent: number; failed: number }> {
  const row = await db().first<{ queued: number | null; sent: number | null; failed: number | null }>(
    `SELECT SUM(CASE WHEN status='queued' THEN 1 ELSE 0 END) AS queued,
            SUM(CASE WHEN status='sent' THEN 1 ELSE 0 END) AS sent,
            SUM(CASE WHEN status='failed' THEN 1 ELSE 0 END) AS failed
     FROM email_outbox WHERE merchant_id = ?`,
    [merchantId],
  );
  return { queued: row?.queued ?? 0, sent: row?.sent ?? 0, failed: row?.failed ?? 0 };
}
