import { NextResponse, type NextRequest } from 'next/server';
import { HUB_DEVICE_COOKIE, hubHidden, routeDecision } from '@/lib/surface';

export function middleware(req: NextRequest) {
  const { pathname, searchParams } = req.nextUrl;
  const decision = routeDecision(req.headers.get('host'), pathname, process.env.ADMIN_HOST);
  if (decision.action === 'redirect') return NextResponse.redirect(new URL(decision.to, req.url));
  const pass = req.cookies.get(HUB_DEVICE_COOKIE)?.value;
  // Mesma resposta de um endereço que não existe: nada indica que há um painel aqui.
  if (decision.action === 'notFound' || hubHidden(pathname, pass, searchParams.get('t'))) return NextResponse.rewrite(new URL('/nao-existe', req.url));
  const res = NextResponse.next();
  // Renova o passe a cada visita ao painel, para o navegador não esquecer dele.
  if (pass && pathname.startsWith('/login/hub')) {
    res.cookies.set(HUB_DEVICE_COOKIE, pass, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 400 * 86_400 });
  }
  return res;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
