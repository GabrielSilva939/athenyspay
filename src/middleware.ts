import { NextResponse, type NextRequest } from 'next/server';
import { HUB_PATH_HEADER } from '@/lib/hub-return';
import { routeDecision } from '@/lib/surface';

export function middleware(req: NextRequest) {
  const decision = routeDecision(req.headers.get('host'), req.nextUrl.pathname, process.env.ADMIN_HOST);
  if (decision.action === 'redirect') return NextResponse.redirect(new URL(decision.to, req.url));
  if (decision.action === 'notFound') return NextResponse.rewrite(new URL('/nao-existe', req.url));
  if (!req.nextUrl.pathname.startsWith('/login/hub/')) return NextResponse.next();
  // Diz ao painel da equipe qual página foi pedida, para a entrada devolver a pessoa ao mesmo lugar.
  const headers = new Headers(req.headers);
  headers.set(HUB_PATH_HEADER, req.nextUrl.pathname);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
