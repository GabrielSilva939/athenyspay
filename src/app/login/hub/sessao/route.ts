import { getAdminSession } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/** Pergunta da tela de entrada: este navegador já está dentro do painel? Fora dele, responde como um endereço que não existe. */
export async function GET(req: Request) {
  const site = req.headers.get('sec-fetch-site');
  const inside = (!site || site === 'same-origin') && (await getAdminSession());
  return new Response(null, { status: inside ? 204 : 404, headers: { 'cache-control': 'no-store' } });
}
