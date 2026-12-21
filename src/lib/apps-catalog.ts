/**
 * Catálogo de apps de Integrações > Apps, no mesmo formato da Cakto (levantado no painel dela em 21/12/2026).
 * Sem import de servidor: usado também pelos componentes do navegador.
 *
 * - `url: true`  → o lojista cola a URL que o app fornece e a Athenys envia o webhook no formato Cakto.
 * - `url: false` → a Athenys chama a API do app com as credenciais (UTMify, Memberkit, Cademí).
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
  },
  {
    id: 'activecampaign',
    name: 'ActiveCampaign',
    category: 'E-mail e CRM',
    description: 'Coloca o cliente em listas e automações de e-mail conforme o evento.',
    url: true,
    events: FULL,
    fields: [{ key: 'api_key', label: 'Api Key', secret: true, required: true }],
    color: '#356ae6',
    helpUrl: 'https://www.activecampaign.com',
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
      { key: 'classroom_ids', label: 'IDs das turmas (opcional)', placeholder: 'Ex.: 1234, 5678', help: 'Separe por vírgula. Sem turmas, o aluno é criado sem matrícula.' },
    ],
    color: '#7b5cff',
    helpUrl: 'https://memberkit.com.br',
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
  },
];

export const appById = (id: string): AppDef | undefined => APPS.find((a) => a.id === id);

/** Eventos que o app recebe: os escolhidos (se o app deixa escolher) ou os fixos. */
export function appEvents(app: AppDef, chosen: string[]): string[] {
  if (!app.events) return app.fixedEvents ?? ['purchase_approved'];
  return [...new Set(chosen)].filter((e) => app.events!.includes(e));
}
