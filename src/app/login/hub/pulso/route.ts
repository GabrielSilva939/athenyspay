import { NextResponse } from 'next/server';
import { getAdminSession } from '@/lib/auth';
import { hubPulse } from '@/lib/domain/admin-metrics';

export const dynamic = 'force-dynamic';

/** Diz se algo mudou desde a última olhada. Só para quem está dentro do painel. */
export async function GET() {
  if (!(await getAdminSession())) return new NextResponse(null, { status: 404 });
  return new NextResponse(await hubPulse(), { headers: { 'cache-control': 'no-store', 'content-type': 'text/plain' } });
}
