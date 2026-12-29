import type { Ask } from './handoff';

/** Pedido de exemplo do painel e da documentação: só leva os dados que a loja escolheu enviar. */
export function checkoutExample(ask: Ask, returnUrl: string | null) {
  return {
    external_reference: 'PEDIDO-1042',
    items: [{ name: 'Poltrona Olimpo', details: 'Cor: Terracota', amount: 189000, quantity: 1, image_url: 'https://sualoja.com.br/poltrona.jpg' }],
    shipping: { name: 'Transportadora', amount: 8990, min_days: 5, max_days: 9 },
    collect: { ...ask },
    ...(ask.customer && ask.document
      ? null
      : { customer: { ...(ask.customer ? null : { name: 'Marina Duarte', email: 'marina@email.com', phone: '61999990000' }), ...(ask.document ? null : { document: '52998224725' }) } }),
    ...(ask.address ? null : { address: { zip: '70040010', street: 'SBN Quadra 1', number: '100', district: 'Asa Norte', city: 'Brasília', state: 'DF' } }),
    return_url: returnUrl || 'https://sualoja.com.br/obrigado',
  };
}

const key = (k: string) => (/^[a-z_]+$/i.test(k) ? k : `'${k}'`);
const quote = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

function print(value: unknown, lang: 'js' | 'php', depth: number): string {
  const [open, close] = lang === 'js' ? (Array.isArray(value) ? ['[', ']'] : ['{', '}']) : ['[', ']'];
  if (typeof value === 'string') return quote(value);
  if (typeof value !== 'object' || value === null) return String(value);
  const pad = '  '.repeat(depth);
  const rows = Array.isArray(value)
    ? value.map((v) => print(v, lang, depth + 1))
    : Object.entries(value).map(([k, v]) => `${lang === 'js' ? `${key(k)}: ` : `'${k}' => `}${print(v, lang, depth + 1)}`);
  return `${open}\n${rows.map((r) => `${pad}  ${r},`).join('\n')}\n${pad}${close}`;
}

/** Pix dentro do site da loja: só a cobrança. A página é da loja. */
export const pixExample = {
  external_reference: 'PEDIDO-1042',
  amount: 197990,
  description: 'Poltrona Olimpo (Cor: Terracota)',
  customer: { name: 'Marina Duarte', email: 'marina@email.com', document: '52998224725' },
};

function pixCode(lang: 'js' | 'php', base: string): string {
  if (lang === 'js') {
    return `// No servidor da loja, quando o comprador escolher Pix
const r = await fetch('${base}/payments', {
  method: 'POST',
  headers: {
    Authorization: \`Bearer \${process.env.ATHENYS_KEY}\`,
    'Content-Type': 'application/json',
    'Idempotency-Key': 'PEDIDO-1042',
  },
  body: JSON.stringify(${print(pixExample, 'js', 1)}),
});
const cobranca = await r.json();
// Mostre na sua página:
//   cobranca.pix.qr_code_svg      o QR Code
//   cobranca.pix.copy_paste_code  o copia e cola
// Para saber se foi pago: GET ${base}/payments/{cobranca.id}
// status "paid" quer dizer que o Pix caiu`;
  }
  return `<?php
// No servidor da loja, quando o comprador escolher Pix
$curl = curl_init('${base}/payments');
curl_setopt_array($curl, [
  CURLOPT_POST => true,
  CURLOPT_RETURNTRANSFER => true,
  CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . getenv('ATHENYS_KEY'), 'Content-Type: application/json', 'Idempotency-Key: PEDIDO-1042'],
  CURLOPT_POSTFIELDS => json_encode(${print(pixExample, 'php', 1)}),
]);
$cobranca = json_decode(curl_exec($curl), true);
// Mostre na sua página:
//   $cobranca['pix']['qr_code_svg']      o QR Code
//   $cobranca['pix']['copy_paste_code']  o copia e cola
// Para saber se foi pago: GET ${base}/payments/{id}
// status "paid" quer dizer que o Pix caiu`;
}

export function exampleCode(lang: 'js' | 'php', base: string, ask: Ask, returnUrl: string | null, mode: 'checkout' | 'pix' = 'checkout'): string {
  if (mode === 'pix') return pixCode(lang, base);
  const body = checkoutExample(ask, returnUrl);
  if (lang === 'js') {
    return `// No servidor da loja, quando o comprador clicar em pagar
const r = await fetch('${base}/checkouts', {
  method: 'POST',
  headers: {
    Authorization: \`Bearer \${process.env.ATHENYS_KEY}\`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify(${print(body, 'js', 1)}),
});
const checkout = await r.json();
// Leve o comprador para checkout.url`;
  }
  return `<?php
// No servidor da loja, quando o comprador clicar em pagar
$curl = curl_init('${base}/checkouts');
curl_setopt_array($curl, [
  CURLOPT_POST => true,
  CURLOPT_RETURNTRANSFER => true,
  CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . getenv('ATHENYS_KEY'), 'Content-Type: application/json'],
  CURLOPT_POSTFIELDS => json_encode(${print(body, 'php', 1)}),
]);
$checkout = json_decode(curl_exec($curl), true);
header('Location: ' . $checkout['url'], true, 303);`;
}
