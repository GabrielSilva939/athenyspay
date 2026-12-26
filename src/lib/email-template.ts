import { escapeHtml } from './email';

export type EmailContent = {
  /** Nome no topo: a loja ou a Athenys. */
  brand: string;
  title: string;
  paragraphs: string[];
  button?: { label: string; url: string };
  /** Código grande, para digitar. */
  code?: string;
  /** Linhas "rótulo: valor" do pedido. */
  facts?: [string, string][];
  /** Texto menor, depois do botão. */
  notes?: string[];
};

/** Monta o HTML e o texto puro do e-mail. Todo conteúdo é escapado aqui. */
export function renderEmail(c: EmailContent): { html: string; text: string } {
  const e = escapeHtml;
  const p = (t: string, style: string) => `<p style="margin:0 0 14px;${style}">${e(t)}</p>`;
  const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#0A0A0B">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0A0A0B"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;font-family:Inter,Arial,sans-serif;font-size:15px;line-height:1.6;color:#EFE9DD"><tr><td>
<p style="margin:0 0 22px;font-family:Georgia,serif;font-size:15px;letter-spacing:.12em;color:#D9A84E">${e(c.brand)}</p>
<h1 style="margin:0 0 16px;font-family:Georgia,serif;font-weight:500;font-size:24px;line-height:1.3;color:#EFE9DD">${e(c.title)}</h1>
${c.paragraphs.map((t) => p(t, 'color:#c9c2b4')).join('')}
${c.button ? `<p style="margin:26px 0"><a href="${e(c.button.url)}" style="display:inline-block;background:#D9A84E;color:#0A0A0B;padding:14px 28px;border-radius:999px;text-decoration:none;font-weight:600">${e(c.button.label)}</a></p>` : ''}
${c.code ? `<p style="margin:0 0 20px;font-family:'Courier New',monospace;font-size:32px;letter-spacing:.24em;color:#F3DCA4">${e(c.code)}</p>` : ''}
${c.facts?.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 20px;border-top:1px solid #26262a">${c.facts.map(([k, v]) => `<tr><td style="padding:9px 12px 9px 0;border-bottom:1px solid #26262a;color:#a59f93;font-size:14px">${e(k)}</td><td align="right" style="padding:9px 0;border-bottom:1px solid #26262a;font-size:14px;color:#EFE9DD">${e(v)}</td></tr>`).join('')}</table>` : ''}
${(c.notes ?? []).map((t) => p(t, 'color:#a59f93;font-size:13px')).join('')}
</td></tr></table></td></tr></table></body></html>`;
  const text = [
    c.brand,
    c.title,
    ...c.paragraphs,
    c.button ? `${c.button.label}: ${c.button.url}` : '',
    c.code ? `Código: ${c.code}` : '',
    (c.facts ?? []).map(([k, v]) => `${k}: ${v}`).join('\n'),
    ...(c.notes ?? []),
  ].filter(Boolean).join('\n\n');
  return { html, text };
}
