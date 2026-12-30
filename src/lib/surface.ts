/**
 * Separação entre o site dos lojistas e o painel administrativo, por host.
 *
 * Com ADMIN_HOST definido (ex.: admin.seudominio.com.br):
 *  - no host do admin, a raiz vai para o painel e tudo fora dele, de /api e dos arquivos estáticos é redirecionado para lá;
 *  - nos demais hosts, o painel é 404.
 * Sem ADMIN_HOST (como está hoje), o painel fica em /login/hub no mesmo endereço do site.
 *
 * Mantido sem dependências para rodar no middleware (Edge).
 */

/** Passe do navegador liberado para o painel. Aqui só se olha o formato: quem confere no banco é o servidor. */
export const HUB_DEVICE_COOKIE = 'cp_hub_dev';
const TOKEN = /^[\w-]{43}$/;

/**
 * O painel não existe para quem chega sem passe nem link de uso único.
 * Qualquer outro endereço dentro de /login cai na mesma regra: assim a resposta do painel é igual à de um nome inventado.
 */
export function hubHidden(pathname: string, pass: string | undefined, linkToken: string | null): boolean {
  if (pathname === '/login' || !isUnder(pathname, '/login')) return false;
  if (!isUnder(pathname, '/login/hub')) return true;
  if (pathname === '/login/hub/convite' || pathname === '/login/hub/aparelho') return !TOKEN.test(linkToken ?? '');
  return !TOKEN.test(pass ?? '');
}

export type RouteDecision =
  | { action: 'next' }
  | { action: 'redirect'; to: string }
  | { action: 'notFound' };

export function normalizeHost(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase().replace(/:\d+$/, '');
}

const isUnder = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`);

export function routeDecision(
  rawHost: string | null | undefined,
  pathname: string,
  rawAdminHost: string | null | undefined,
): RouteDecision {
  const adminHost = normalizeHost(rawAdminHost);
  if (!adminHost) return { action: 'next' };

  const host = normalizeHost(rawHost);
  if (host === adminHost) {
    if (pathname === '/') return { action: 'redirect', to: '/login/hub' };
    if (isUnder(pathname, '/login/hub') || isUnder(pathname, '/api')) return { action: 'next' };
    if (pathname.startsWith('/_next') || /\.[a-z0-9]+$/i.test(pathname)) return { action: 'next' };
    return { action: 'redirect', to: '/login/hub' };
  }

  if (isUnder(pathname, '/login/hub')) return { action: 'notFound' };
  return { action: 'next' };
}
