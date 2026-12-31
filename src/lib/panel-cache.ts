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

let renewer: (() => void) | null = null;
/** O menu registra como buscar tudo de novo (a página aberta e as que ficam prontas). */
export function onRenew(fn: () => void): () => void {
  renewer = fn;
  return () => { if (renewer === fn) renewer = null; };
}
/** Algo mudou agora: troca a página aberta e prepara as outras de novo. */
export const renewNow = () => renewer?.();

type Busy = (running: number) => void;
let running = 0;
const busy = new Set<Busy>();
/** Avisa quando uma ação do servidor começa e termina, para o botão clicado mostrar que recebeu o clique. */
export function onAction(fn: Busy): () => void {
  busy.add(fn);
  return () => { busy.delete(fn); };
}
const isAction = (init?: RequestInit) => init?.method === 'POST' && new Headers(init.headers).has('next-action');
const count = (by: number) => { running += by; busy.forEach((fn) => fn(running)); };

/** Quanto tempo depois de guardadas as páginas são buscadas de novo, sem segurar o clique. */
export const RENEW_MS = 90_000;

/**
 * Link que vale deixar pronto quando o mouse chega nele. Fica de fora o que baixa arquivo, abre em outra aba,
 * sai do painel ou mostra um segredo uma vez (essas páginas só ficam prontas a partir de outra página).
 */
export function readyHref(a: Pick<HTMLAnchorElement, 'href' | 'target' | 'hasAttribute'>, here: { origin: string; pathname: string; search: string }): string | null {
  if (!a.href || a.target || a.hasAttribute('download')) return null;
  let url: URL;
  try { url = new URL(a.href); } catch { return null; }
  if (url.origin !== here.origin || !/^\/(dashboard|login\/hub)(\/|$)/.test(url.pathname) || /\/exportar(\/|$)/.test(url.pathname)) return null;
  if (url.pathname === here.pathname && (url.search === here.search || SECRET.has(url.pathname))) return null;
  return url.pathname + url.search;
}
/** Telas que mostram chave, código ou link uma única vez. */
export const SECRET = new Set(['/dashboard/api-keys', '/dashboard/webhooks', '/login/hub/seguranca', '/login/hub/equipe', '/login/hub/conta']);

let watching = false;
/** Observa as ações do painel, uma vez por aba. */
export function watchActions(): void {
  if (watching) return;
  watching = true;
  const send = window.fetch;
  window.fetch = async (...args: Parameters<typeof fetch>) => {
    if (!isAction(args[1])) return send(...args);
    count(1);
    try {
      const res = await send(...args);
      if (leavesPagesOld(args[1], res)) markStale();
      return res;
    } finally {
      count(-1);
    }
  };
}
