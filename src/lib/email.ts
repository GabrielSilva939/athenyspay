/**
 * Envio de e-mails transacionais. Dois provedores, escolhidos pelas variáveis de ambiente:
 * - Resend (API HTTP): RESEND_API_KEY + EMAIL_FROM, com remetente de um domínio verificado;
 * - SMTP: SMTP_USER + SMTP_PASS (padrão: Gmail com senha de app). EMAIL_FROM é opcional.
 * Sem nenhum deles nada é enviado: os e-mails ficam na fila.
 */
export type EmailProvider = 'resend' | 'smtp';

export function emailProviderStatus(): { configured: boolean; provider: EmailProvider | null; from: string | null } {
  const from = process.env.EMAIL_FROM || null;
  if (process.env.RESEND_API_KEY && from) return { configured: true, provider: 'resend', from };
  if (process.env.SMTP_USER && process.env.SMTP_PASS) return { configured: true, provider: 'smtp', from: from ?? process.env.SMTP_USER };
  return { configured: false, provider: null, from };
}

export function escapeHtml(v: string): string {
  return v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

export type EmailInput = {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Nome que aparece como remetente (a loja). O endereço é sempre o da plataforma. */
  fromName?: string | null;
  replyTo?: string | null;
};
export type EmailResult = { ok: true } | { ok: false; error: string };

/** "Nome <a@b>" ou só "a@b". O nome informado troca o padrão, sem caracteres que quebrem o cabeçalho. */
export function senderFor(from: string, fromName?: string | null): { name: string; address: string } {
  const m = from.match(/^\s*"?([^"<]*)"?\s*<([^>]+)>\s*$/);
  const clean = (fromName ?? '').replace(/[\r\n"<>,;:@\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  return { name: clean || m?.[1].trim() || 'Athenys Pay', address: (m?.[2] ?? from).trim() };
}

async function sendBySmtp(input: EmailInput, sender: { name: string; address: string }): Promise<EmailResult> {
  const { createTransport } = await import('nodemailer');
  const port = Number(process.env.SMTP_PORT || 465);
  const transport = createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port,
    secure: port === 465,
    requireTLS: port !== 465,
    // O Google mostra a senha de app em blocos com espaços; coladas assim, ela também funciona.
    auth: { user: process.env.SMTP_USER, pass: (process.env.SMTP_PASS ?? '').replace(/\s+/g, '') },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  try {
    await transport.sendMail({ from: sender, to: input.to, replyTo: input.replyTo || undefined, subject: input.subject, html: input.html, text: input.text });
    return { ok: true };
  } finally {
    transport.close();
  }
}

export async function sendEmail(input: EmailInput): Promise<EmailResult> {
  const { configured, provider, from } = emailProviderStatus();
  if (!configured || !from) return { ok: false, error: 'provider_not_configured' };
  const sender = senderFor(from, input.fromName);
  try {
    if (provider === 'smtp') return await sendBySmtp(input, sender);
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: `${sender.name} <${sender.address}>`,
        to: [input.to],
        subject: input.subject,
        html: input.html,
        text: input.text,
        ...(input.replyTo ? { reply_to: input.replyTo } : {}),
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return { ok: false, error: `http_${res.status}` };
    return { ok: true };
  } catch (err) {
    // Do SMTP guarda só o código (ex.: EAUTH): a mensagem completa pode trazer dados da conta.
    const code = (err as { code?: unknown })?.code;
    return { ok: false, error: typeof code === 'string' ? code : err instanceof Error ? err.message.slice(0, 200) : 'network_error' };
  }
}

/** Texto do erro para quem vê o painel. */
export function emailErrorLabel(error: string | null): string | null {
  if (!error) return null;
  if (error === 'replaced') return 'Trocado por outro endereço';
  if (error === 'EAUTH' || error === 'http_401' || error === 'http_403') return 'Conta de envio recusada pelo provedor';
  if (error === 'EENVELOPE' || error === 'http_422') return 'Endereço de e-mail recusado';
  if (error === 'http_429') return 'Limite de envios atingido, nova tentativa em seguida';
  return 'Falha no envio, nova tentativa em seguida';
}
