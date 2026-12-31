/**
 * Página do painel da equipe para onde voltar depois da entrada. Sem dependências: roda no middleware (Edge) e no navegador.
 * Só aceita endereço de dentro do painel, para o link da entrada não servir de desvio para outro site.
 */
const HUB = '/login/hub';
/** Cabeçalho que o middleware preenche com a página pedida (o que vier de fora é descartado). */
export const HUB_PATH_HEADER = 'x-hub-path';

const OUTSIDE = new Set(['entrar', 'codigo', 'convite', 'presenca', 'visitas', 'pulso', 'avisos', 'sessao']);

export function hubReturn(value: string | null | undefined): string {
  const path = value ?? '';
  if (!/^\/login\/hub(\/[a-z0-9_-]+){1,3}$/i.test(path)) return HUB;
  return OUTSIDE.has(path.split('/')[3]) ? HUB : path;
}

/** `?volta=...` para a tela de entrada. A primeira página é o padrão e não precisa ir no endereço. */
export function returnQuery(value: string | null | undefined, lead: '?' | '&' = '?'): string {
  const path = hubReturn(value);
  return path === HUB ? '' : `${lead}volta=${encodeURIComponent(path)}`;
}
