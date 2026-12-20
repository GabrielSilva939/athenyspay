import { NextResponse, type NextRequest } from 'next/server';
import { routeDecision } from '@/lib/surface';

export function middleware(req: NextRequest) {
  const decision = routeDecision(req.headers.get('host'), req.nextUrl.pathname, process.env.ADMIN_HOST);
  if (decision.action === 'redirect') return NextResponse.redirect(new URL(decision.to, req.url));
  if (decision.action === 'notFound') return new NextResponse('Página não encontrada.', { status: 404 });
  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
