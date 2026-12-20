import { cookies } from 'next/headers';
import { ONE_TIME_COOKIE } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/**
 * POST — apaga o cookie de segredo de uso único depois que a página o exibiu.
 * Route Handler (e não Server Action) para não forçar re-render que removeria o segredo da tela antes da cópia.
 */
export async function POST() {
  const jar = await cookies();
  jar.delete({ name: ONE_TIME_COOKIE, path: '/dashboard' });
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
}
