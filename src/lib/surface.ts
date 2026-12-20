/**
 * Separação entre o site dos lojistas e o painel administrativo, por host.
 *
 * Com ADMIN_HOST definido (ex.: admin.seudominio.com.br):
 *  - no host do admin, a raiz vai para /admin e tudo fora de /admin, /api e arquivos estáticos é redirecionado para /admin;
 *  - nos demais hosts, qualquer caminho /admin é 404.
 * Sem ADMIN_HOST (desenvolvimento local), nada muda: /admin fica no mesmo host.
 *
 * Mantido sem dependências para rodar no middleware (Edge).
 */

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
    if (pathname === '/') return { action: 'redirect', to: '/admin' };
    if (isUnder(pathname, '/admin') || isUnder(pathname, '/api')) return { action: 'next' };
    if (pathname.startsWith('/_next') || /\.[a-z0-9]+$/i.test(pathname)) return { action: 'next' };
    return { action: 'redirect', to: '/admin' };
  }

  if (isUnder(pathname, '/admin')) return { action: 'notFound' };
  return { action: 'next' };
}
