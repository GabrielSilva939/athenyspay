/**
 * Catálogo de apps de Integrações > Apps, no mesmo formato da Cakto (levantado no painel dela em 21/12/2026).
 * Sem import de servidor: usado também pelos componentes do navegador.
 *
 * - `url: true`  → o lojista cola a URL que o app fornece e a Athenys envia o webhook no formato Cakto.
 * - `url: false` → a Athenys chama a API do app com as credenciais (UTMify, Memberkit, ActiveCampaign, Cademí).
 * - `events`     → eventos que o lojista escolhe; sem lista, o app recebe sempre `fixedEvents`.
 */

export type AppField = { key: string; label: string; secret?: boolean; required?: boolean; placeholder?: string; help?: string };

export type AppDef = {
  id: string;
  name: string;
  category: string;
  description: string;
  url: boolean;
  events?: string[];
  fixedEvents?: string[];
  fields: AppField[];
  /** Cor da marca usada no nome do app dentro do bloco. */
  color: string;
  helpUrl?: string;
  /** false = o formato segue a Cakto, mas ainda falta confirmar com uma conta real do app. */
  confirmed: boolean;
  /** Passo a passo mostrado no painel do app. */
  steps: string[];
  /** Mostra os IDs dos produtos, quando o app pede para ligar cada produto pelo ID. */
  productIds?: boolean;
  /** Aviso ao lado do botão Testar, quando a venda de exemplo tem efeito dentro do app. */
  testNote?: string;
};

const FULL = [
  'boleto_gerado',
  'pix_gerado',
  'purchase_approved',
  'purchase_refused',
  'refund',
  'chargeback',
  'subscription_canceled',
  'subscription_renewed',
  'checkout_abandonment',
  'nubank_gerado',
  'picpay_gerado',
  'subscription_created',
  'subscription_renewal_refused',
  'subscription_paused',
  'subscription_reactivated',
];

export const APPS: AppDef[] = [
  {
    id: 'notazz',
    name: 'Notazz',
    category: 'Nota fiscal',
    description: 'Emite a nota fiscal de cada venda aprovada.',
    url: true,
    events: ['purchase_approved', 'refund', 'chargeback', 'installment_paid'],
    fields: [],
    color: '#f2f2f2',
    helpUrl: 'https://notazz.com',
    confirmed: true,
    steps: [
      'Na Notazz, abra Configurações > Integrações, clique em adicionar e escolha Cakto (a Athenys envia no mesmo formato).',
      'Copie a URL de callback que aparece.',
      'Aqui, clique em + Adicionar, cole a URL e salve.',
      'Volte à Notazz, deixe o status Ativo, escolha a empresa e o tipo de nota e salve.',
    ],
    productIds: true,
    testNote: 'Antes de testar, desligue a emissão automática na Notazz. A venda de exemplo pode virar uma nota de verdade.',
  },
  {
    id: 'themembers',
    name: 'TheMembers',
    category: 'Área de membros',
    description: 'Libera e remove o acesso do aluno na área de membros.',
    url: true,
    events: [
      'purchase_approved',
      'refund',
      'chargeback',
      'subscription_created',
      'subscription_canceled',
      'subscription_renewed',
      'subscription_paused',
      'subscription_reactivated',
      'installments_overdue',
      'installments_regularized',
      'installments_canceled',
    ],
    fields: [
      { key: 'platform_token', label: 'Token da Plataforma', secret: true, required: true },
      { key: 'product_id', label: 'ID do Produto', secret: true, required: true },
    ],
    color: '#ffffff',
    helpUrl: 'https://themembers.com.br',
    confirmed: false,
    steps: [
      'Peça ao suporte da TheMembers para liberar o checkout Cakto na sua conta (a Athenys envia no mesmo formato).',
      'Na TheMembers, abra Plataforma > Configurações, copie a URL do webhook e o Token.',
      'Aqui, clique em + Adicionar e cole os dados.',
      'No produto da TheMembers, use o ID do produto abaixo.',
    ],
    productIds: true,
    testNote: 'O teste envia uma aluna de exemplo (maria@exemplo.com).',
  },
  {
    id: 'activecampaign',
    name: 'ActiveCampaign',
    category: 'E-mail e CRM',
    description: 'Cria o contato com tags do evento e do produto, para disparar suas automações de e-mail.',
    url: false,
    events: FULL,
    fields: [
      { key: 'api_url', label: 'URL da API', required: true, placeholder: 'https://suaconta.api-us1.com' },
      { key: 'api_key', label: 'Api Key', secret: true, required: true },
      { key: 'list_id', label: 'ID da lista (opcional)', placeholder: 'Ex.: 3', help: 'O contato entra nesta lista ao gerar o Pix ou comprar.' },
    ],
    color: '#356ae6',
    helpUrl: 'https://www.activecampaign.com',
    confirmed: true,
    steps: [
      'Na ActiveCampaign, abra Configurações > Desenvolvedor.',
      'Copie a URL e a chave da API.',
      'Aqui, clique em + Adicionar e cole as duas. O ID da lista é opcional.',
      'Crie suas automações com o gatilho "tag adicionada". Exemplo: Athenys - Compra aprovada.',
    ],
    testNote: 'O teste cria um contato de exemplo (maria@exemplo.com).',
  },
  {
    id: 'spedy',
    name: 'Spedy',
    category: 'Nota fiscal',
    description: 'Emite nota fiscal de serviço e de produto automaticamente.',
    url: true,
    fixedEvents: ['purchase_approved', 'refund'],
    fields: [{ key: 'secret', label: 'Chave secreta da sua integração spedy', secret: true, required: true }],
    color: '#f2f2f2',
    helpUrl: 'https://spedy.com.br',
    confirmed: true,
    steps: [
      'Na Spedy, abra Apps, clique em Cakto e em Nova Integração (a Athenys envia no mesmo formato).',
      'Copie a URL da integração.',
      'Invente uma chave secreta e cole a mesma chave na Spedy e aqui.',
      'Onde a Spedy pede o e-mail da Cakto, use o e-mail da sua conta Athenys.',
    ],
    productIds: true,
    testNote: 'Antes de testar, deixe a Spedy em "Não emitir automaticamente". A venda de exemplo pode virar uma nota de verdade.',
  },
  {
    id: 'astron',
    name: 'Astron Members',
    category: 'Área de membros',
    description: 'Libera o acesso do aluno na Astron Members.',
    url: true,
    fixedEvents: ['purchase_approved', 'refund', 'chargeback'],
    fields: [],
    color: '#e4324a',
    helpUrl: 'https://astronmembers.com',
    confirmed: true,
    steps: [
      'Na Astron, abra Gateways e escolha Cakto (a Athenys envia no mesmo formato).',
      'Copie a URL de webhook e cole aqui em + Adicionar.',
      'Selecione um produto só. Para outro produto, crie outra integração.',
      'Na Astron, cole o ID do produto que aparece abaixo.',
    ],
    productIds: true,
    testNote: 'O teste cria um aluno de exemplo (maria@exemplo.com).',
  },
  {
    id: 'memberkit',
    name: 'memberkit',
    category: 'Área de membros',
    description: 'Cria o aluno e matricula nas turmas da Memberkit.',
    url: false,
    fixedEvents: ['purchase_approved', 'refund'],
    fields: [
      { key: 'api_key', label: 'Chave secreta', secret: true, required: true, help: 'Na Memberkit: Configurações > Chave de API.' },
      { key: 'classroom_ids', label: 'IDs das turmas (opcional)', placeholder: 'Ex.: 1234, 5678', help: 'Separe por vírgula. Sem turma e sem assinatura, o aluno é criado sem matrícula.' },
      { key: 'membership_level_id', label: 'ID da assinatura (opcional)', placeholder: 'Ex.: 321', help: 'Use no lugar das turmas, para dar acesso por nível de assinatura.' },
    ],
    color: '#7b5cff',
    helpUrl: 'https://memberkit.com.br',
    confirmed: true,
    steps: [
      'Na Memberkit, abra Configurações > Chave de API e copie a chave.',
      'Copie o ID da turma ou da assinatura que o aluno vai receber.',
      'Aqui, clique em + Adicionar, escolha o produto e cole os dados.',
      'Para cada produto com turma diferente, crie uma integração.',
    ],
    testNote: 'O teste cria um aluno de exemplo (maria@exemplo.com).',
  },
  {
    id: 'utmify',
    name: 'UTMify',
    category: 'Rastreamento',
    description: 'Envia cada venda com as UTMs para a UTMify calcular o ROAS dos anúncios.',
    url: false,
    events: ['boleto_gerado', 'pix_gerado', 'purchase_approved', 'purchase_refused', 'refund', 'chargeback', 'subscription_canceled', 'subscription_renewed', 'checkout_abandonment', 'picpay_gerado', 'nubank_gerado', 'subscription_created'],
    fields: [{ key: 'api_token', label: 'API Token', secret: true, required: true, help: 'Na UTMify: Integrações > Webhooks > Credenciais de API.' }],
    color: '#4f7cf6',
    helpUrl: 'https://utmify.com.br',
    confirmed: true,
    steps: [
      'Na UTMify, abra Integrações > Webhooks > Credenciais de API e crie uma credencial.',
      'Copie o token.',
      'Aqui, clique em + Adicionar, cole o token e salve.',
    ],
    testNote: 'O teste só valida o token. A UTMify não grava a venda de exemplo.',
  },
  {
    id: 'smsfunnel',
    name: 'smsfunnel',
    category: 'SMS e WhatsApp',
    description: 'Dispara SMS e WhatsApp de recuperação e de boas-vindas.',
    url: true,
    events: FULL,
    fields: [],
    color: '#ffffff',
    helpUrl: 'https://smsfunnel.com.br',
    confirmed: false,
    steps: [
      'No SMSFunnel, abra Integrações e escolha Cakto, se ela aparecer na sua conta (a Athenys envia no mesmo formato).',
      'Copie o link de integração.',
      'Aqui, clique em + Adicionar, cole o link e escolha os eventos.',
    ],
    testNote: 'O teste usa um telefone de exemplo.',
  },
  {
    id: 'voxuy',
    name: 'voxuy',
    category: 'WhatsApp',
    description: 'Recuperação de vendas e entrega de acesso pelo WhatsApp.',
    url: true,
    events: FULL,
    fields: [
      { key: 'api_token', label: 'Token API', secret: true, required: true },
      { key: 'plan_id', label: 'Id do Plano', secret: true, required: true },
    ],
    color: '#3d7bff',
    helpUrl: 'https://voxuy.com',
    confirmed: false,
    steps: [
      'Na Voxuy, abra Produtos, crie um produto com a automação Voxuy-API, adicione um plano e copie o código dele.',
      'Em Integrações > API VOXUY, copie a URL e o token.',
      'Aqui, clique em + Adicionar e cole os três dados.',
    ],
    testNote: 'O teste usa um telefone de exemplo.',
  },
  {
    id: 'cademi',
    name: 'Cademí',
    category: 'Área de membros',
    description: 'Libera e bloqueia o acesso do aluno na Cademí.',
    url: false,
    fixedEvents: ['purchase_approved', 'refund'],
    fields: [
      { key: 'token', label: 'Token', secret: true, required: true, help: 'Token da entrega "Postback personalizado" na Cademí.' },
      { key: 'api_key', label: 'API Key', secret: true, required: true },
      { key: 'domain', label: 'Domínio Cademí', required: true, placeholder: 'suaescola.cademi.com.br' },
    ],
    color: '#f0436b',
    helpUrl: 'https://cademi.com.br',
    confirmed: false,
    steps: [
      'Na Cademí, abra Integrações, crie a integração e copie o Token e a API Key.',
      'Aqui, clique em + Adicionar e cole os dados e o seu domínio.',
      'Na Cademí, ligue cada produto à entrega usando o ID do produto abaixo.',
    ],
    productIds: true,
    testNote: 'O teste cria uma entrega de exemplo (maria@exemplo.com).',
  },
];

export const appById = (id: string): AppDef | undefined => APPS.find((a) => a.id === id);

/** Eventos que o app recebe: os escolhidos (se o app deixa escolher) ou os fixos. */
export function appEvents(app: AppDef, chosen: string[]): string[] {
  if (!app.events) return app.fixedEvents ?? ['purchase_approved'];
  return [...new Set(chosen)].filter((e) => app.events!.includes(e));
}
