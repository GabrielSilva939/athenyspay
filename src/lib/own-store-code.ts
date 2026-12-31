import type { Ask, AskGroup } from './handoff';

/** Campos que a página da loja envia para o checkout de um produto. O nome é o que /l/<link>/pedido sabe ler. */
export type StoreField = { group: AskGroup; name: string; label: string; attrs: string };

export const STORE_FIELDS: StoreField[] = [
  { group: 'customer', name: 'nome', label: 'Nome completo', attrs: 'autocomplete="name" required' },
  { group: 'customer', name: 'email', label: 'E-mail', attrs: 'type="email" autocomplete="email" required' },
  { group: 'customer', name: 'celular', label: 'Celular com DDD', attrs: 'type="tel" autocomplete="tel" required' },
  { group: 'document', name: 'cpf', label: 'CPF ou CNPJ', attrs: 'inputmode="numeric" required' },
  { group: 'address', name: 'cep', label: 'CEP', attrs: 'inputmode="numeric" autocomplete="postal-code" required' },
  { group: 'address', name: 'rua', label: 'Rua', attrs: 'autocomplete="address-line1" required' },
  { group: 'address', name: 'numero', label: 'Número', attrs: 'required' },
  { group: 'address', name: 'complemento', label: 'Complemento', attrs: '' },
  { group: 'address', name: 'bairro', label: 'Bairro', attrs: 'required' },
  { group: 'address', name: 'cidade', label: 'Cidade', attrs: 'autocomplete="address-level2" required' },
  { group: 'address', name: 'uf', label: 'Estado (UF)', attrs: 'maxlength="2" autocomplete="address-level1" required' },
];

/** O que o site da loja envia: só os grupos que ela já pergunta. */
export const storeFields = (ask: Ask): StoreField[] => STORE_FIELDS.filter((f) => !ask[f.group]);

/** Formulário pronto. Nunca leva dado preenchido: cada cliente digita os seus. */
export function formCode(url: string, ask: Ask): string {
  const fields = storeFields(ask);
  if (!fields.length) return `<a href="${url}">Comprar agora</a>`;
  return `<form action="${url}/pedido" method="post">
${fields.map((f) => `  <label>${f.label} <input name="${f.name}"${f.attrs ? ` ${f.attrs}` : ''}></label>`).join('\n')}
  <button type="submit">Ir para o pagamento</button>
</form>`;
}

/** Para o site que já tem o formulário: muda só a primeira linha dele. */
export const formTag = (url: string): string => `<form action="${url}/pedido" method="post">`;
