/**
 * O menu do painel deixa as páginas mais usadas já carregadas no navegador, e o clique abre na hora.
 * Aqui fica o aviso de que algo mudou depois disso: a próxima página aberta busca os dados de novo.
 */
let stale = false;

export const markStale = () => { stale = true; };
export function takeStale(): boolean {
  const was = stale;
  stale = false;
  return was;
}

/** Ação do servidor que não limpou sozinha as páginas guardadas (as que redirecionam ou revalidam já limpam). */
export function leavesPagesOld(init: RequestInit | undefined, res: Pick<Response, 'headers'>): boolean {
  if (init?.method !== 'POST' || !new Headers(init.headers).has('next-action')) return false;
  const revalidated = res.headers.get('x-action-revalidated');
  return !res.headers.get('x-action-redirect') && (!revalidated || revalidated === '[[],0,0]');
}

let watching = false;
/** Observa as ações do painel, uma vez por aba. */
export function watchActions(): void {
  if (watching) return;
  watching = true;
  const send = window.fetch;
  window.fetch = async (...args: Parameters<typeof fetch>) => {
    const res = await send(...args);
    if (leavesPagesOld(args[1], res)) markStale();
    return res;
  };
}
