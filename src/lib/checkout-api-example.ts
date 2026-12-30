import type { Ask } from './handoff';

/** Pedido fictício, para abrir o checkout de exemplo e para a documentação. Nunca entra no código que o vendedor copia. */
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

type Lang = 'js' | 'php';
const HEAD = `// Roda no servidor da loja, sozinho, a cada compra.
// "pedido" é a compra feita agora no site, com os dados do cliente.
// Se o site usa outros nomes, troque só o que começa com`;

/** Os dados vêm sempre do pedido da loja: um valor fixo aqui iria igual em todas as compras. */
function checkoutFields(lang: Lang, ask: Ask): string {
  const js = lang === 'js';
  const rows = (pad: string, from: string, fields: [string, string][]) =>
    fields.map(([k, v]) => (js ? `${pad}${k}: ${from}.${v},` : `${pad}'${k}' => ${from}['${v}'],`)).join('\n');
  const group = (name: string, from: string, fields: [string, string][]) =>
    fields.length ? `\n${js ? `      ${name}: {` : `    '${name}' => [`}\n${rows(js ? '        ' : '      ', from, fields)}\n${js ? '      },' : '    ],'}` : '';
  const customer: [string, string][] = [
    ...(ask.customer ? [] : ([['name', 'nome'], ['email', 'email'], ['phone', 'celular']] as [string, string][])),
    ...(ask.document ? [] : ([['document', 'cpf']] as [string, string][])),
  ];
  const address: [string, string][] = ask.address ? [] : [['zip', 'cep'], ['street', 'rua'], ['number', 'numero'], ['complement', 'complemento'], ['district', 'bairro'], ['city', 'cidade'], ['state', 'uf']];
  return group('customer', js ? 'pedido.cliente' : "$pedido['cliente']", customer) + group('address', js ? 'pedido.endereco' : "$pedido['endereco']", address);
}

function checkoutCode(lang: Lang, base: string, ask: Ask): string {
  if (lang === 'js') {
    return `${HEAD}
// "pedido." ou "item."
export async function pagarComAthenys(pedido) {
  const r = await fetch('${base}/checkouts', {
    method: 'POST',
    headers: {
      Authorization: \`Bearer \${process.env.ATHENYS_KEY}\`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      external_reference: String(pedido.numero),
      items: pedido.itens.map((item) => ({
        name: item.nome,
        details: item.variacao, // cor, tamanho
        amount: Math.round(item.preco * 100), // de reais para centavos
        quantity: item.quantidade,
        image_url: item.foto, // endereço completo, com https://
      })),
      shipping: { // apague este bloco se o pedido não tem entrega
        name: pedido.frete.nome,
        amount: Math.round(pedido.frete.valor * 100),
        min_days: pedido.frete.prazoMinimo,
        max_days: pedido.frete.prazoMaximo,
      },${checkoutFields('js', ask)}
    }),
  });
  const checkout = await r.json();
  if (!r.ok) throw new Error(checkout.error.message);
  return checkout.url; // leve o comprador para este endereço
}`;
  }
  return `<?php
${HEAD}
// $pedido ou $item
function pagarComAthenys(array $pedido): string {
  $curl = curl_init('${base}/checkouts');
  $dados = [
    'external_reference' => (string) $pedido['numero'],
    'items' => array_map(fn ($item) => [
      'name' => $item['nome'],
      'details' => $item['variacao'] ?? null, // cor, tamanho
      'amount' => (int) round($item['preco'] * 100), // de reais para centavos
      'quantity' => (int) $item['quantidade'],
      'image_url' => $item['foto'] ?? null, // endereço completo, com https://
    ], $pedido['itens']),
    'shipping' => [ // apague este bloco se o pedido não tem entrega
      'name' => $pedido['frete']['nome'],
      'amount' => (int) round($pedido['frete']['valor'] * 100),
      'min_days' => $pedido['frete']['prazo_minimo'] ?? null,
      'max_days' => $pedido['frete']['prazo_maximo'] ?? null,
    ],${checkoutFields('php', ask)}
  ];
  curl_setopt_array($curl, [
    CURLOPT_POST => true,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . getenv('ATHENYS_KEY'), 'Content-Type: application/json'],
    CURLOPT_POSTFIELDS => json_encode($dados),
  ]);
  $checkout = json_decode((string) curl_exec($curl), true);
  if (empty($checkout['url'])) throw new Exception($checkout['error']['message'] ?? 'Sem resposta da Athenys');
  return $checkout['url']; // leve o comprador para este endereço
}`;
}

/** Pix dentro do site da loja: só a cobrança. A página é da loja. */
function pixCode(lang: Lang, base: string): string {
  if (lang === 'js') {
    return `${HEAD}
// "pedido."
export async function gerarPixAthenys(pedido) {
  const r = await fetch('${base}/payments', {
    method: 'POST',
    headers: {
      Authorization: \`Bearer \${process.env.ATHENYS_KEY}\`,
      'Content-Type': 'application/json',
      'Idempotency-Key': String(pedido.numero), // o mesmo pedido nunca gera dois Pix
    },
    body: JSON.stringify({
      external_reference: String(pedido.numero),
      amount: Math.round(pedido.total * 100), // de reais para centavos
      description: \`Pedido \${pedido.numero}\`,
      customer: {
        name: pedido.cliente.nome,
        email: pedido.cliente.email,
        document: pedido.cliente.cpf,
        phone: pedido.cliente.celular,
      },
    }),
  });
  const cobranca = await r.json();
  if (!r.ok) throw new Error(cobranca.error.message);
  return cobranca;
}
// Mostre na sua página:
//   cobranca.pix.qr_code_svg      o QR Code
//   cobranca.pix.copy_paste_code  o copia e cola
// Para saber se foi pago: GET ${base}/payments/{cobranca.id}
// status "paid" quer dizer que o Pix caiu`;
  }
  return `<?php
${HEAD}
// $pedido
function gerarPixAthenys(array $pedido): array {
  $curl = curl_init('${base}/payments');
  $dados = [
    'external_reference' => (string) $pedido['numero'],
    'amount' => (int) round($pedido['total'] * 100), // de reais para centavos
    'description' => 'Pedido ' . $pedido['numero'],
    'customer' => [
      'name' => $pedido['cliente']['nome'],
      'email' => $pedido['cliente']['email'],
      'document' => $pedido['cliente']['cpf'],
      'phone' => $pedido['cliente']['celular'],
    ],
  ];
  curl_setopt_array($curl, [
    CURLOPT_POST => true,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => [
      'Authorization: Bearer ' . getenv('ATHENYS_KEY'),
      'Content-Type: application/json',
      'Idempotency-Key: ' . $pedido['numero'], // o mesmo pedido nunca gera dois Pix
    ],
    CURLOPT_POSTFIELDS => json_encode($dados),
  ]);
  $cobranca = json_decode((string) curl_exec($curl), true);
  if (empty($cobranca['pix'])) throw new Exception($cobranca['error']['message'] ?? 'Sem resposta da Athenys');
  return $cobranca;
}
// Mostre na sua página:
//   $cobranca['pix']['qr_code_svg']      o QR Code
//   $cobranca['pix']['copy_paste_code']  o copia e cola
// Para saber se foi pago: GET ${base}/payments/{id}
// status "paid" quer dizer que o Pix caiu`;
}

/** Código pronto para o site. Quem pede cada dado e a página de volta valem pelo painel, sem mexer no código. */
export function exampleCode(lang: Lang, base: string, ask: Ask, mode: 'checkout' | 'pix' = 'checkout'): string {
  return mode === 'pix' ? pixCode(lang, base) : checkoutCode(lang, base, ask);
}
