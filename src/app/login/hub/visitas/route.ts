import { NextResponse } from 'next/server';
import { getAdminSession } from '@/lib/auth';
import { listVisits } from '@/lib/domain/hub-visits';

export const dynamic = 'force-dynamic';

/** Lista ao vivo de quem está na tela de entrada. Só para quem está dentro do painel. */
export async function GET() {
  if (!(await getAdminSession())) return new NextResponse(null, { status: 404 });
  return NextResponse.json({ visits: await listVisits() }, { headers: { 'cache-control': 'no-store' } });
}
