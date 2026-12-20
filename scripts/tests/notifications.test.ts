import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

describe('e-mails transacionais', () => {
  const saved = { key: process.env.RESEND_API_KEY, from: process.env.EMAIL_FROM };
  beforeEach(() => {
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM;
  });
  afterEach(() => {
    if (saved.key === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = saved.key;
    if (saved.from === undefined) delete process.env.EMAIL_FROM;
    else process.env.EMAIL_FROM = saved.from;
  });

  it('escapa caracteres HTML do nome do comprador', () => {
    const { escapeHtml } = require('../../src/lib/email') as typeof import('../../src/lib/email');
    assert.equal(escapeHtml('<script>"A&B"\'</script>'), '&lt;script&gt;&quot;A&amp;B&quot;&#39;&lt;/script&gt;');
  });

  it('só considera configurado com chave e remetente', () => {
    const { emailProviderStatus } = require('../../src/lib/email') as typeof import('../../src/lib/email');
    assert.equal(emailProviderStatus().configured, false);
    process.env.RESEND_API_KEY = 're_x';
    assert.equal(emailProviderStatus().configured, false);
    process.env.EMAIL_FROM = 'ChacalPay <pagamentos@exemplo.com.br>';
    assert.equal(emailProviderStatus().configured, true);
  });

  it('sem provedor, o envio não é tentado', async () => {
    const { sendEmail } = require('../../src/lib/email') as typeof import('../../src/lib/email');
    const r = await sendEmail({ to: 'a@b.com.br', subject: 's', html: '<p>x</p>', text: 'x' });
    assert.deepEqual(r, { ok: false, error: 'provider_not_configured' });
  });
});
