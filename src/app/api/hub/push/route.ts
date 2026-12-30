import { NextResponse } from 'next/server';
import { getAdminSession } from '@/lib/auth';
import { hasAdminPush, notifyAdmins, removeAdminPush, saveAdminPush } from '@/lib/domain/push';
import { HUB } from '@/lib/domain/hub';
import { AppError } from '@/lib/util';

export const dynamic = 'force-dynamic';

/** Avisos do painel da Athenys neste aparelho: PUT confere, POST liga (e manda um de teste), DELETE desliga. */
async function run(req: Request, act: (userId: string, body: { endpoint?: unknown }) => Promise<Record<string, unknown>>) {
  try {
    const admin = await getAdminSession();
    if (!admin) throw new AppError('Entre no painel de novo.', 401, 'unauthorized');
    const body = await req.json().catch(() => null);
    if (typeof body?.endpoint !== 'string') throw new AppError('Aparelho não informado.', 400, 'invalid_subscription');
    return NextResponse.json(await act(admin.id, body));
  } catch (err) {
    if (err instanceof AppError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error('[hub/push]', err);
    return NextResponse.json({ error: 'Erro interno.' }, { status: 500 });
  }
}

export const PUT = (req: Request) => run(req, async (id, b) => ({ on: await hasAdminPush(id, String(b.endpoint)) }));

export const POST = (req: Request) => run(req, async (id, b) => {
  await saveAdminPush(id, b as unknown as Parameters<typeof saveAdminPush>[1], req.headers.get('user-agent'));
  await notifyAdmins({ title: 'Avisos do painel ligados', body: 'Entradas, saques, cadastros e suporte vão aparecer aqui.', url: HUB, tag: 'hub:teste' }, id);
  return { on: true };
});

export const DELETE = (req: Request) => run(req, async (id, b) => {
  await removeAdminPush(id, String(b.endpoint));
  return { on: false };
});
