import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

describe('checkout personalizado', () => {
  it('valida cor, limites e normaliza campos vazios', () => {
    const { cleanCheckoutInput } = require('../../src/lib/domain/checkout') as typeof import('../../src/lib/domain/checkout');
    const c = cleanCheckoutInput({ headline: '  Curso  ', message: '', accentColor: '#FF7A00', successMessage: 'x'.repeat(400) });
    assert.equal(c.headline, 'Curso');
    assert.equal(c.message, null);
    assert.equal(c.accent_color, '#ff7a00');
    assert.equal(c.success_message!.length, 240);
    assert.throws(() => cleanCheckoutInput({ headline: '', message: '', accentColor: 'red', successMessage: '' }), /#RRGGBB/);
    const empty = cleanCheckoutInput({ headline: '', message: '', accentColor: '', successMessage: '' });
    assert.equal(empty.accent_color, null);
  });
});
