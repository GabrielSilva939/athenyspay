import { db } from '../db';
import { newId, nowIso } from '../util';
import { emailProviderStatus, escapeHtml, sendEmail } from '../email';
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
  if (kind === 'payment_paid') {
    const subject = `Pagamento confirmado: ${amount} · ${brand}`;
    const text = `Olá, ${p.customer_name}.\n\nRecebemos seu pagamento de ${amount} para ${brand}.\nDescrição: ${p.description ?? 'Pagamento'}\n\nGuarde este e-mail como comprovante. Acesse ${link} para ver os detalhes.`;
    const html = `<p>Olá, ${escapeHtml(p.customer_name)}.</p><p>Recebemos seu pagamento de <strong>${amount}</strong> para ${escapeHtml(brand)}.</p><p>Descrição: ${escapeHtml(p.description ?? 'Pagamento')}</p><p>Guarde este e-mail como comprovante. <a href="${escapeHtml(link)}">Ver detalhes</a>.</p>`;
    return { subject, text, html };
  }
  const subject = `Seu Pix venceu: ${amount} · ${brand}`;
  const text = `Olá, ${p.customer_name}.\n\nO Pix de ${amount} para ${brand} venceu sem pagamento.\nSe ainda quiser pagar, peça um novo código ao vendedor ou acesse ${link}.`;
  const html = `<p>Olá, ${escapeHtml(p.customer_name)}.</p><p>O Pix de <strong>${amount}</strong> para ${escapeHtml(brand)} venceu sem pagamento.</p><p>Se ainda quiser pagar, peça um novo código ao vendedor ou <a href="${escapeHtml(link)}">acesse a cobrança</a>.</p>`;
  return { subject, text, html };
}

/** Enfileira o e-mail ao comprador. Nunca lança erro: não pode atrapalhar o fluxo de pagamento. */
export async function queueCustomerNotification(merchant: MerchantRow, p: PaymentRow, kind: 'payment_paid' | 'payment_expired'): Promise<void> {
  try {
    if (!p.customer_email) return;
    const settings = await getNotificationSettings(merchant.id);
    if (kind === 'payment_paid' && !settings.emailPaid) return;
    if (kind === 'payment_expired' && !settings.emailExpired) return;
    const msg = buildMessage(kind, merchant, p);
    await db().run(
      `INSERT INTO email_outbox (id, merchant_id, payment_id, kind, to_email, subject, body_html, body_text, status, attempts, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', 0, ?)`,
      [newId('eml'), merchant.id, p.id, kind, p.customer_email, msg.subject, msg.html, msg.text, nowIso()],
    );
  } catch (err) {
    console.error('[notifications] falha ao enfileirar e-mail', err);
  }
}

/** Envia os e-mails pendentes. Sem provedor configurado, não faz nada (ficam na fila). */
export async function processOutbox(limit = 50): Promise<{ sent: number; failed: number; pending: number }> {
  if (!emailProviderStatus().configured) {
    const pending = await db().first<{ n: number }>("SELECT COUNT(*) AS n FROM email_outbox WHERE status = 'queued'");
    return { sent: 0, failed: 0, pending: pending?.n ?? 0 };
  }
  const due = await db().all<OutboxRow & { body_html: string; body_text: string }>(
    "SELECT * FROM email_outbox WHERE status = 'queued' AND attempts < ? ORDER BY created_at LIMIT ?",
    [MAX_ATTEMPTS, limit],
  );
  let sent = 0;
  let failed = 0;
  for (const m of due) {
    const r = await sendEmail({ to: m.to_email, subject: m.subject, html: m.body_html, text: m.body_text });
    if (r.ok) {
      sent++;
      await db().run("UPDATE email_outbox SET status = 'sent', attempts = attempts + 1, sent_at = ?, last_error = NULL WHERE id = ?", [nowIso(), m.id]);
    } else {
      failed++;
      const attempts = m.attempts + 1;
      await db().run(
        "UPDATE email_outbox SET attempts = ?, last_error = ?, status = ? WHERE id = ?",
        [attempts, r.error, attempts >= MAX_ATTEMPTS ? 'failed' : 'queued', m.id],
      );
    }
  }
  const pending = await db().first<{ n: number }>("SELECT COUNT(*) AS n FROM email_outbox WHERE status = 'queued'");
  return { sent, failed, pending: pending?.n ?? 0 };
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
