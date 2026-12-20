import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { removePushSubscription, savePushSubscription } from '@/lib/domain/push';
import { AppError } from '@/lib/util';

export const dynamic = 'force-dynamic';

function fail(err: unknown) {
  if (err instanceof AppError) return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
  console.error('[push/subscribe]', err);
  return NextResponse.json({ error: 'Erro interno.' }, { status: 500 });
}

export async function POST(req: Request) {
  try {
    const user = await getCurrentUser();
    if (!user || user.role !== 'merchant') throw new AppError('Faça login como lojista.', 401, 'unauthorized');
    const body = await req.json().catch(() => null);
    await savePushSubscription(user.id, body, req.headers.get('user-agent'));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return fail(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const user = await getCurrentUser();
    if (!user || user.role !== 'merchant') throw new AppError('Faça login como lojista.', 401, 'unauthorized');
    const body = (await req.json().catch(() => null)) as { endpoint?: string } | null;
    if (typeof body?.endpoint !== 'string') throw new AppError('Inscrição não informada.', 400, 'invalid_subscription');
    await removePushSubscription(user.id, body.endpoint);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return fail(err);
  }
}
