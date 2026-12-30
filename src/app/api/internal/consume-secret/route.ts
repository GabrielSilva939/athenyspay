import { cookies } from 'next/headers';
import { ONE_TIME_COOKIE } from '@/lib/auth';
import { HUB } from '@/lib/domain/hub';
import { HUB_DEVICE_COOKIE } from '@/lib/surface';

export const dynamic = 'force-dynamic';

/**
 * POST — apaga o cookie de segredo de uso único depois que a página o exibiu.
 * Route Handler (e não Server Action) para não forçar re-render que removeria o segredo da tela antes da cópia.
 */
export async function POST() {
  // Um cabeçalho por caminho: o jar do Next guarda só um cookie por nome. O do painel só vai para quem já é de lá.
  const paths = (await cookies()).has(HUB_DEVICE_COOKIE) ? ['/dashboard', HUB] : ['/dashboard'];
  const headers = new Headers({ 'cache-control': 'no-store' });
  for (const path of paths) headers.append('set-cookie', `${ONE_TIME_COOKIE}=; Path=${path}; Max-Age=0; HttpOnly; SameSite=Strict`);
  return new Response(null, { status: 204, headers });
}
