/** Suporte da Athenys no WhatsApp. No site, os mesmos números estão em public/landing.html. */
export const SUPPORT_PHONES = [
  { number: '5538988440466', label: '(38) 98844-0466' },
  { number: '5538999302937', label: '(38) 99930-2937' },
] as const;

export const SUPPORT_TOPICS = [
  { id: 'documentos', title: 'Aprovar minha documentação', hint: 'Cadastro em análise, documento recusado ou dado errado', text: 'preciso de ajuda com a aprovação da minha documentação.' },
  { id: 'taxas', title: 'Mudar minhas taxas', hint: 'Taxa do Pix, taxa fixa e prazo de liberação', text: 'quero conversar sobre as minhas taxas.' },
  { id: 'rotas', title: 'Adquirentes e rotas', hint: 'Conversão, troca de adquirente ou Pix que não gera', text: 'preciso de ajuda com a adquirente do meu Pix.' },
  { id: 'saques', title: 'Saque e saldo', hint: 'Prazo, chave Pix ou valor que não caiu', text: 'preciso de ajuda com um saque.' },
  { id: 'integracoes', title: 'Integrar minha loja', hint: 'API, webhooks, apps e checkout', text: 'preciso de ajuda para integrar a minha loja.' },
  { id: 'outro', title: 'Outro assunto', hint: 'Qualquer outra dúvida', text: 'preciso de ajuda.' },
] as const;

export type SupportTopic = (typeof SUPPORT_TOPICS)[number]['id'];

export const supportUrl = (number: string, text: string) => `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
