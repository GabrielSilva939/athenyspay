import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { sendTestToUser } from '@/lib/domain/push';
import { AppError } from '@/lib/util';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const user = await getCurrentUser();
    if (!user || user.role !== 'merchant') throw new AppError('Faça login como lojista.', 401, 'unauthorized');
    const body = (await req.json().catch(() => null)) as { step?: unknown } | null;
    const step = Number.isInteger(body?.step) && Number(body?.step) >= 0 ? Number(body?.step) : 1;
    const result = await sendTestToUser(user.id, step);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    if (err instanceof AppError) return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    console.error('[push/test]', err);
    return NextResponse.json({ error: 'Erro interno.' }, { status: 500 });
  }
}
