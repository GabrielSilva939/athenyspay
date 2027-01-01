/**
 * Fonte única da documentação da API Athenys Pay.
 * As páginas /docs e /dashboard/docs e o arquivo /api/v1/openapi.json são gerados a partir daqui,
 * então a documentação nunca fica diferente do comportamento real.
 */

import { checkoutExample } from './checkout-api-example';

export interface SpecParam {
  name: string;
  in: 'path' | 'query' | 'header' | 'body';
  type: string;
  required: boolean;
  description: string;
}

export interface SpecEndpoint {
  id: string;
  group: string;
  method: 'GET' | 'POST' | 'DELETE';
  path: string;
  summary: string;
  description: string;
  params: SpecParam[];
  requestExample?: unknown;
  responseExample: unknown;
  errors: { code: string; status: number; meaning: string }[];
}

export const API_VERSION = 'v1';

export const API_GROUPS = [
  { id: 'intro', title: 'Introdução' },
  { id: 'payments', title: 'Cobranças Pix' },
  { id: 'checkouts', title: 'Lojas conectadas' },
  { id: 'products', title: 'Produtos e links' },
  { id: 'coupons', title: 'Cupons' },
  { id: 'balance', title: 'Saldo e saques' },
  { id: 'webhooks', title: 'Webhooks' },
  { id: 'errors', title: 'Erros e limites' },
] as const;

const PAYMENT_EXAMPLE = {
  id: 'pay_3bf4d7b7419a2e4005a54dae',
  object: 'payment',
  status: 'pending',
  method: 'pix',
  amount_cents: 28521,
  fee_cents: 1140,
  net_cents: 27381,
  currency: 'BRL',
  description: 'Curso online + Garantia estendida',
  customer: { name: 'Ana Souza', email: 'ana@exemplo.com', document: null },
  metadata: { coupon: 'GROWTH10', subtotal_cents: '31690' },
  payment_link_id: null,
  pix: {
    txid: 'ATHENYS000000000000000000000000001',
    copy_paste_code: '00020126...6304ABCD',
    qr_code_svg: '<svg ...>',
    qr_code_base64: 'data:image/png;base64,iVBORw0KGgo...',
    qr_code_url: 'https://athenyspay.com.br/pay/pay_3bf4d7b7419a2e4005a54dae/qr.png',
    expires_at: '2026-12-01T12:00:00.000Z',
  },
  created_at: '2026-12-01T11:00:00.000Z',
  paid_at: null,
  refunded_at: null,
  expires_at: '2026-12-01T12:00:00.000Z',
};

const { collect, items, shipping, customer, address, external_reference, return_url } = checkoutExample({ customer: false, document: false, address: false }, null);
const CHECKOUT_EXAMPLE = {
  id: 'chk_5d0c1f7e9a3b48c6d2e4f801',
  object: 'checkout',
  status: 'open',
  url: 'https://.../c/chk_5d0c1f7e9a3b48c6d2e4f801',
  amount_cents: 197990,
  collect,
  items,
  discount: 0,
  shipping: [shipping],
  customer: { ...customer, company: null },
  address: { ...address, complement: null },
  external_reference,
  metadata: {},
  return_url,
  payment_id: null,
  created_at: '2026-12-01T11:00:00.000Z',
  expires_at: '2026-12-02T11:00:00.000Z',
};

const COUPON_EXAMPLE = {
  id: 'cpn_8d1e2f3a4b5c6d7e8f9a0b1c',
  object: 'coupon',
  code: 'BEMVINDO10',
  type: 'percent',
  percent_off: 10,
  amount_off_cents: null,
  max_uses: 100,
  uses: 0,
  expires_at: null,
  active: true,
  created_at: '2026-12-01T11:00:00.000Z',
};

const ERR_AUTH = { code: 'unauthorized', status: 401, meaning: 'Chave ausente, inválida ou revogada.' };
const ERR_VALIDATION = { code: 'invalid_request_error', status: 400, meaning: 'Campo inválido. A mensagem explica qual.' };

const PRODUCT_EXAMPLE = {
  id: 'prd_61dd994c40ef5ea6bc9e7ea4',
  object: 'product',
  name: 'Mentoria Athenys Black',
  description: 'Oito encontros ao vivo e comunidade fechada.',
  kind: 'digital',
  price_cents: 49700,
  image_url: null,
  stock: null,
  active: true,
  checkout_url: 'https://athenyspay.com.br/l/lnk_90d4f9d09802e60b6c2f736a',
  payment_link_id: 'lnk_90d4f9d09802e60b6c2f736a',
  created_at: '2026-12-20T15:00:00.000Z',
};
const LINK_EXAMPLE = {
  id: 'lnk_90d4f9d09802e60b6c2f736a',
  object: 'payment_link',
  name: 'Mentoria Athenys Black',
  description: null,
  amount_cents: 49700,
  active: true,
  url: 'https://athenyspay.com.br/l/lnk_90d4f9d09802e60b6c2f736a',
  created_at: '2026-12-20T15:00:00.000Z',
};
const ERR_SCOPE = { code: 'insufficient_scope', status: 403, meaning: 'A chave não tem o escopo necessário. Crie outra chave com o escopo.' };

export const API_ENDPOINTS: SpecEndpoint[] = [
  {
    id: 'list-products',
    group: 'products',
    method: 'GET',
    path: '/api/v1/products',
    summary: 'Listar produtos',
    description: 'Lista os produtos da conta com o link do checkout de cada um. Escopo: products:read.',
    params: [],
    responseExample: { object: 'list', data: [PRODUCT_EXAMPLE] },
    errors: [ERR_SCOPE],
  },
  {
    id: 'get-product',
    group: 'products',
    method: 'GET',
    path: '/api/v1/products/{id}',
    summary: 'Consultar produto',
    description: 'Retorna um produto. Escopo: products:read.',
    params: [{ name: 'id', in: 'path', type: 'string', required: true, description: 'ID do produto (prd_...).' }],
    responseExample: PRODUCT_EXAMPLE,
    errors: [ERR_SCOPE],
  },
  {
    id: 'list-links',
    group: 'products',
    method: 'GET',
    path: '/api/v1/payment-links',
    summary: 'Listar links de pagamento',
    description: 'Lista os links de pagamento (checkouts). Escopo: links:read.',
    params: [],
    responseExample: { object: 'list', data: [LINK_EXAMPLE] },
    errors: [ERR_SCOPE],
  },
  {
    id: 'create-link',
    group: 'products',
    method: 'POST',
    path: '/api/v1/payment-links',
    summary: 'Criar link de pagamento',
    description: 'Cria um checkout com valor fixo. Escopo: links:write.',
    params: [
      { name: 'name', in: 'body', type: 'string', required: true, description: '2 a 100 caracteres.' },
      { name: 'amount_cents', in: 'body', type: 'integer', required: true, description: 'Valor em centavos.' },
      { name: 'description', in: 'body', type: 'string', required: false, description: 'Até 300 caracteres.' },
    ],
    requestExample: { name: 'Mentoria Athenys Black', amount_cents: 49700 },
    responseExample: LINK_EXAMPLE,
    errors: [ERR_SCOPE],
  },
  {
    id: 'create-payment',
    group: 'payments',
    method: 'POST',
    path: '/api/v1/payments',
    summary: 'Criar cobrança Pix',
    description:
      'Cria uma cobrança Pix com QR Code e código copia e cola. O QR vem em SVG, em imagem PNG (`qr_code_base64`) e como endereço de imagem (`qr_code_url`), pronto para um bot mandar na conversa. O valor é sempre em centavos inteiros. Se `coupon_code` for enviado, o desconto é calculado no servidor e o valor cobrado é o valor final. Envie `Idempotency-Key` para repetir a mesma requisição sem criar duplicatas: a segunda chamada devolve a cobrança existente com status 200.',
    params: [
      { name: 'Idempotency-Key', in: 'header', type: 'string', required: false, description: 'Até 255 caracteres. Repetições com a mesma chave devolvem a mesma cobrança.' },
      { name: 'amount', in: 'body', type: 'integer', required: true, description: 'Valor em centavos, entre 100 e 100000000. Ex.: 1050 = R$ 10,50.' },
      { name: 'description', in: 'body', type: 'string', required: false, description: 'Descrição exibida ao pagador.' },
      { name: 'customer', in: 'body', type: 'object', required: true, description: 'Objeto com name (obrigatório), email, document e phone. Envie os quatro: há adquirente que só gera o Pix com todos.' },
      { name: 'coupon_code', in: 'body', type: 'string', required: false, description: 'Código de cupom ativo da sua conta.' },
      { name: 'metadata', in: 'body', type: 'object', required: false, description: 'Pares chave/valor livres, devolvidos em todas as respostas.' },
      { name: 'postback_url', in: 'body', type: 'string', required: false, description: 'URL HTTPS que recebe payment.created, payment.paid, payment.expired e payment.refunded só desta cobrança. Para checkouts e plataformas: o lojista cola apenas a chave secreta. Ao receber o aviso, confirme o status em GET /api/v1/payments/{id}.' },
      { name: 'external_reference', in: 'body', type: 'string', required: false, description: 'ID do pedido na sua plataforma (até 120 caracteres). Volta em metadata.external_reference nas respostas e nos avisos.' },
    ],
    requestExample: {
      amount: 31690,
      description: 'Curso online',
      customer: { name: 'Ana Souza', email: 'ana@exemplo.com', document: '529.982.247-25', phone: '(11) 98888-7777' },
      coupon_code: 'GROWTH10',
      metadata: { pedido: '1234' },
    },
    responseExample: PAYMENT_EXAMPLE,
    errors: [ERR_AUTH, ERR_VALIDATION, { code: 'coupon_exhausted', status: 400, meaning: 'O cupom atingiu o limite de usos.' }],
  },
  {
    id: 'create-checkout',
    group: 'checkouts',
    method: 'POST',
    path: '/api/v1/checkouts',
    summary: 'Criar checkout',
    description:
      'Para loja com código próprio. Envie o pedido e leve o comprador para o endereço de url, que vale por 24 horas. Em collect, diga o que a Athenys pergunta: true pede o que faltar e false não pergunta, porque a loja já pediu: o nome e o endereço aparecem prontos, e o CPF e o celular com parte dos números escondida. Sem collect, vale a escolha feita no painel, em Lojas conectadas. Se um grupo está como false e falta um dado obrigatório, a API responde com o nome do campo.',
    params: [
      { name: 'store', in: 'body', type: 'string', required: false, description: 'ID da loja conectada (loja_…). Só é preciso com uma chave da conta inteira: a chave gerada na tela da loja já diz de qual ela é.' },
      { name: 'items', in: 'body', type: 'array', required: true, description: 'De 1 a 50 produtos: name, amount (preço de cada um, em centavos), quantity, details (cor, tamanho) e image_url.' },
      { name: 'collect', in: 'body', type: 'object', required: false, description: 'customer (nome, e-mail e celular), document (CPF ou CNPJ) e address (entrega), cada um true ou false.' },
      { name: 'customer', in: 'body', type: 'object', required: false, description: 'name, email, phone, document e company. O que a loja enviar já vem preenchido. Com collect.customer em false, name é obrigatório.' },
      { name: 'address', in: 'body', type: 'object', required: false, description: 'zip, street, number, complement, district, city e state (UF). Com collect.address em false, só complement é opcional.' },
      { name: 'shipping', in: 'body', type: 'object ou array', required: false, description: 'Frete: name, amount, min_days e max_days. Envie uma lista de até 5 para o comprador escolher. Sem shipping, o pedido não tem entrega e o endereço não é usado.' },
      { name: 'discount', in: 'body', type: 'integer', required: false, description: 'Desconto dado pela loja, em centavos.' },
      { name: 'return_url', in: 'body', type: 'string', required: false, description: 'Página da loja para onde o comprador volta depois de pagar.' },
      { name: 'external_reference', in: 'body', type: 'string', required: false, description: 'Número do pedido na loja (até 120 caracteres).' },
      { name: 'postback_url', in: 'body', type: 'string', required: false, description: 'URL HTTPS que recebe os avisos deste pedido, como payment.paid. O ID do checkout vem em data.metadata.checkout_id. Ao receber, confirme o status em GET /api/v1/checkouts/{id}.' },
      { name: 'metadata', in: 'body', type: 'object', required: false, description: 'Até 20 pares chave/valor livres.' },
    ],
    requestExample: checkoutExample({ customer: false, document: false, address: false }, null),
    responseExample: CHECKOUT_EXAMPLE,
    errors: [
      ERR_AUTH,
      { code: 'invalid_checkout', status: 400, meaning: 'Campo inválido. A mensagem explica qual.' },
      { code: 'store_mismatch', status: 400, meaning: 'A chave usada é de outra loja.' },
      { code: 'missing_customer', status: 400, meaning: 'collect.customer está em false e faltou o nome.' },
      { code: 'missing_address', status: 400, meaning: 'collect.address está em false e faltou parte do endereço. A mensagem lista os campos.' },
    ],
  },
  {
    id: 'get-checkout',
    group: 'checkouts',
    method: 'GET',
    path: '/api/v1/checkouts/{id}',
    summary: 'Consultar checkout',
    description: 'Devolve a situação (open, paid ou expired) e os dados finais do comprador, inclusive os que ele preencheu no checkout. Use para confirmar o pagamento ao receber um aviso.',
    params: [{ name: 'id', in: 'path', type: 'string', required: true, description: 'ID do checkout.' }],
    responseExample: { ...CHECKOUT_EXAMPLE, status: 'paid', payment_id: 'pay_3bf4d7b7419a2e4005a54dae' },
    errors: [ERR_AUTH, { code: 'not_found', status: 404, meaning: 'O checkout não existe ou é de outra conta.' }],
  },
  {
    id: 'list-payments',
    group: 'payments',
    method: 'GET',
    path: '/api/v1/payments',
    summary: 'Listar cobranças',
    description: 'Lista as cobranças mais recentes. Use os filtros para exportar um período. Máximo de 100 itens por página.',
    params: [
      { name: 'status', in: 'query', type: 'string', required: false, description: 'pending, paid, expired ou refunded.' },
      { name: 'limit', in: 'query', type: 'integer', required: false, description: 'De 1 a 100. Padrão: 20.' },
      { name: 'created_from', in: 'query', type: 'date', required: false, description: 'AAAA-MM-DD (início, fuso de Brasília).' },
      { name: 'created_to', in: 'query', type: 'date', required: false, description: 'AAAA-MM-DD (fim do dia, fuso de Brasília).' },
    ],
    responseExample: { object: 'list', data: [PAYMENT_EXAMPLE] },
    errors: [ERR_AUTH, ERR_VALIDATION],
  },
  {
    id: 'get-payment',
    group: 'payments',
    method: 'GET',
    path: '/api/v1/payments/{id}',
    summary: 'Consultar cobrança',
    description: 'Retorna o estado atual de uma cobrança. Use para conciliação. Prefira os webhooks para reagir a mudanças em tempo real.',
    params: [{ name: 'id', in: 'path', type: 'string', required: true, description: 'ID da cobrança (pay_...).' }],
    responseExample: PAYMENT_EXAMPLE,
    errors: [ERR_AUTH, { code: 'not_found', status: 404, meaning: 'Cobrança não existe nesta conta.' }],
  },
  {
    id: 'refund-payment',
    group: 'payments',
    method: 'POST',
    path: '/api/v1/payments/{id}/refund',
    summary: 'Reembolsar cobrança paga',
    description: 'Marca a cobrança como reembolsada, desconta o valor do saldo e avisa por webhook. O dinheiro não volta sozinho: o lojista faz o Pix de volta ao comprador. Só funciona uma vez por cobrança.',
    params: [{ name: 'id', in: 'path', type: 'string', required: true, description: 'ID da cobrança paga.' }],
    responseExample: { ...PAYMENT_EXAMPLE, status: 'refunded', paid_at: '2026-12-01T11:05:00.000Z', refunded_at: '2026-12-01T11:10:00.000Z' },
    errors: [
      ERR_AUTH,
      { code: 'invalid_state', status: 409, meaning: 'A cobrança não está paga ou já foi reembolsada.' },
      { code: 'insufficient_balance', status: 409, meaning: 'Saldo disponível insuficiente para devolver o valor ao pagador.' },
    ],
  },
  {
    id: 'simulate-payment',
    group: 'payments',
    method: 'POST',
    path: '/api/v1/payments/{id}/simulate',
    summary: 'Simular pagamento (ambiente de teste)',
    description: 'Marca uma cobrança pendente como paga, sem Pix real. Disponível apenas quando a simulação está habilitada na plataforma.',
    params: [{ name: 'id', in: 'path', type: 'string', required: true, description: 'ID da cobrança pendente.' }],
    responseExample: { ...PAYMENT_EXAMPLE, status: 'paid', paid_at: '2026-12-01T11:05:00.000Z' },
    errors: [ERR_AUTH, { code: 'simulation_disabled', status: 403, meaning: 'Simulação desligada neste ambiente.' }],
  },
  {
    id: 'list-coupons',
    group: 'coupons',
    method: 'GET',
    path: '/api/v1/coupons',
    summary: 'Listar cupons',
    description: 'Lista todos os cupons da sua conta, com usos e validade.',
    params: [],
    responseExample: { object: 'list', data: [COUPON_EXAMPLE] },
    errors: [ERR_AUTH],
  },
  {
    id: 'create-coupon',
    group: 'coupons',
    method: 'POST',
    path: '/api/v1/coupons',
    summary: 'Criar cupom',
    description: 'Cria um cupom percentual (1 a 90%) ou de valor fixo (em centavos). O código é salvo em maiúsculas e deve ser único na sua conta.',
    params: [
      { name: 'code', in: 'body', type: 'string', required: true, description: '3 a 30 caracteres: letras, números, _ ou -.' },
      { name: 'type', in: 'body', type: 'string', required: true, description: '"percent" ou "amount".' },
      { name: 'percent_off', in: 'body', type: 'integer', required: false, description: 'Obrigatório se type = percent.' },
      { name: 'amount_off_cents', in: 'body', type: 'integer', required: false, description: 'Obrigatório se type = amount. Mínimo 100.' },
      { name: 'max_uses', in: 'body', type: 'integer', required: false, description: 'Limite total de usos.' },
      { name: 'expires_at', in: 'body', type: 'date', required: false, description: 'AAAA-MM-DD. Válido até o fim do dia (horário de Brasília).' },
    ],
    requestExample: { code: 'BEMVINDO10', type: 'percent', percent_off: 10, max_uses: 100 },
    responseExample: COUPON_EXAMPLE,
    errors: [ERR_AUTH, ERR_VALIDATION, { code: 'duplicate_coupon', status: 409, meaning: 'Já existe um cupom com este código.' }],
  },
  {
    id: 'balance',
    group: 'balance',
    method: 'GET',
    path: '/api/v1/balance',
    summary: 'Consultar saldo',
    description: 'Saldo disponível para saque, já descontadas as taxas. Valores em centavos.',
    params: [],
    responseExample: { object: 'balance', currency: 'BRL', available_cents: 35717, entries: [{ id: 'led_1', type: 'payment', amount_cents: 28521, description: 'Cobrança pay_3bf4...', created_at: '2026-12-01T11:05:00.000Z' }] },
    errors: [ERR_AUTH],
  },
  {
    id: 'create-withdrawal',
    group: 'balance',
    method: 'POST',
    path: '/api/v1/withdrawals',
    summary: 'Solicitar saque via Pix',
    description: 'Solicita um saque para a chave Pix informada. Fica em análise até a aprovação da equipe. Se o saque for rejeitado, o valor volta ao saldo.',
    params: [
      { name: 'amount', in: 'body', type: 'integer', required: true, description: 'Valor em centavos.' },
      { name: 'pix_key', in: 'body', type: 'string', required: true, description: 'Chave Pix de destino (CPF, CNPJ, e-mail, telefone ou aleatória).' },
    ],
    requestExample: { amount: 10000, pix_key: 'financeiro@exemplo.com' },
    responseExample: { id: 'wd_0a1b2c3d4e5f', object: 'withdrawal', amount_cents: 10000, pix_key: 'financeiro@exemplo.com', status: 'requested', created_at: '2026-12-01T11:00:00.000Z', reviewed_at: null },
    errors: [ERR_AUTH, ERR_VALIDATION, { code: 'insufficient_balance', status: 409, meaning: 'Saldo disponível insuficiente.' }],
  },
  {
    id: 'list-withdrawals',
    group: 'balance',
    method: 'GET',
    path: '/api/v1/withdrawals',
    summary: 'Listar saques',
    description: 'Lista os saques solicitados pela sua conta.',
    params: [],
    responseExample: { object: 'list', data: [{ id: 'wd_0a1b2c3d4e5f', object: 'withdrawal', amount_cents: 10000, pix_key: 'financeiro@exemplo.com', status: 'paid', created_at: '2026-12-01T11:00:00.000Z', reviewed_at: '2026-12-01T12:00:00.000Z' }] },
    errors: [ERR_AUTH],
  },
  {
    id: 'list-webhooks',
    group: 'webhooks',
    method: 'GET',
    path: '/api/v1/webhook-endpoints',
    summary: 'Listar endpoints de webhook',
    description: 'Lista os endpoints ativos. O segredo de assinatura não é exibido novamente.',
    params: [],
    responseExample: { object: 'list', data: [{ id: 'whe_123', url: 'https://seusite.com.br/webhooks/athenys', events: ['payment.paid'] }] },
    errors: [ERR_AUTH],
  },
  {
    id: 'create-webhook',
    group: 'webhooks',
    method: 'POST',
    path: '/api/v1/webhook-endpoints',
    summary: 'Criar endpoint de webhook',
    description:
      'Cadastra uma URL HTTPS para receber eventos. A resposta traz o segredo (`whsec_...`), mostrado uma única vez, usado para validar a assinatura HMAC-SHA256 de cada entrega.',
    params: [
      { name: 'url', in: 'body', type: 'string', required: true, description: 'URL HTTPS pública. Redes privadas e localhost são bloqueadas.' },
      { name: 'events', in: 'body', type: 'string[]', required: true, description: 'Pelo menos um evento válido: payment.created, payment.paid, payment.expired, payment.refunded ou withdrawal.updated.' },
    ],
    requestExample: { url: 'https://seusite.com.br/webhooks/athenys', events: ['payment.paid', 'payment.refunded'] },
    responseExample: { id: 'whe_123', object: 'webhook_endpoint', url: 'https://seusite.com.br/webhooks/athenys', events: ['payment.paid', 'payment.refunded'], secret: 'whsec_...' },
    errors: [ERR_AUTH, ERR_VALIDATION],
  },
  {
    id: 'delete-webhook',
    group: 'webhooks',
    method: 'DELETE',
    path: '/api/v1/webhook-endpoints?id={id}',
    summary: 'Desativar endpoint de webhook',
    description: 'Desativa o endpoint. Entregas pendentes para ele deixam de ser feitas.',
    params: [{ name: 'id', in: 'query', type: 'string', required: true, description: 'ID do endpoint (whe_...).' }],
    responseExample: { id: 'whe_123', object: 'webhook_endpoint', deleted: true },
    errors: [ERR_AUTH],
  },
];

export const WEBHOOK_HEADERS_DOC = [
  { header: 'athenys-event', meaning: 'Tipo do evento, ex.: payment.paid.' },
  { header: 'athenys-delivery', meaning: 'ID único da entrega. Use para deduplicar.' },
  { header: 'athenys-signature', meaning: 't=<timestamp>,v1=<hmac>. HMAC-SHA256 de "<timestamp>.<corpo bruto>" com o segredo whsec_.' },
];

export const WEBHOOK_EVENTS_DOC = [
  { type: 'payment.created', when: 'Cobrança criada.' },
  { type: 'payment.paid', when: 'Pix confirmado.' },
  { type: 'payment.expired', when: 'Cobrança venceu sem pagamento.' },
  { type: 'payment.refunded', when: 'Reembolso concluído.' },
  { type: 'withdrawal.updated', when: 'Saque mudou de status.' },
  { type: 'pix_gerado', when: 'Formato Cakto: Pix gerado, aguardando pagamento.' },
  { type: 'purchase_approved', when: 'Formato Cakto: compra aprovada (Pix pago).' },
  { type: 'pix_expirado', when: 'Formato Cakto: o Pix venceu sem pagamento.' },
  { type: 'refund', when: 'Formato Cakto: compra reembolsada.' },
];

export const ERROR_DOC = [
  { code: 'invalid_request_error', status: 400, meaning: 'Dados inválidos. A mensagem diz o que corrigir.' },
  { code: 'unauthorized', status: 401, meaning: 'Chave ausente, inválida ou revogada.' },
  { code: 'insufficient_scope', status: 403, meaning: 'A chave não tem o escopo de leitura ou escrita deste recurso.' },
  { code: 'not_found', status: 404, meaning: 'Recurso não existe nesta conta.' },
  { code: 'invalid_state', status: 409, meaning: 'Ação não permitida no estado atual.' },
  { code: 'internal_error', status: 500, meaning: 'Erro interno. Repita com backoff; se persistir, contate o suporte.' },
];
