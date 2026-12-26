import { cleanUtms, recordVisit } from '@/lib/domain/tracking';
import { errorResponse } from '@/lib/api';
import { kickDueWork } from '@/lib/domain/due-work';

export const dynamic = 'force-dynamic';

/** POST /api/public/rastreio: conta uma visita ao checkout com as UTMs (chamado pelo próprio checkout). */
export async function POST(req: Request) {
  try {
    const text = await req.text();
    if (text.length > 4000) return new Response(null, { status: 413 });
    const body = JSON.parse(text) as Record<string, unknown>;
    const counted = await recordVisit(String(body.link ?? ''), String(body.visitor ?? ''), cleanUtms(body), typeof body.device === 'string' ? body.device : null);
    await kickDueWork();
    return Response.json({ ok: true, counted });
  } catch (err) {
    if (err instanceof SyntaxError) return new Response(null, { status: 400 });
    return errorResponse(err);
  }
}
