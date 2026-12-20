/**
 * Envio de e-mails transacionais. Provedor: Resend (API HTTP).
 * Sem RESEND_API_KEY e EMAIL_FROM definidos, nada é enviado: os e-mails ficam na fila.
 */
export function emailProviderStatus(): { configured: boolean; from: string | null } {
  const configured = Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
  return { configured, from: process.env.EMAIL_FROM ?? null };
}

export function escapeHtml(v: string): string {
  return v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

export async function sendEmail(input: { to: string; subject: string; html: string; text: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const { configured, from } = emailProviderStatus();
  if (!configured) return { ok: false, error: 'provider_not_configured' };
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [input.to], subject: input.subject, html: input.html, text: input.text }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return { ok: false, error: `http_${res.status}` };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message.slice(0, 200) : 'network_error' };
  }
}
