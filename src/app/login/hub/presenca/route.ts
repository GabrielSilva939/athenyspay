import { headers } from 'next/headers';
import { entryContext } from '@/lib/auth';
import { leaveVisit, recordVisit } from '@/lib/domain/hub-visits';

export const dynamic = 'force-dynamic';

const coord = (v: string | null, max: number) => {
  const n = v ? Number(v) : NaN;
  return Number.isFinite(n) && Math.abs(n) <= max ? n : null;
};

/** Sinal da tela de entrada: diz que ela está aberta. 404 quando a visita foi bloqueada. */
export async function POST(req: Request) {
  const head = await headers();
  if (head.get('sec-fetch-site') && head.get('sec-fetch-site') !== 'same-origin') return new Response(null, { status: 404 });
  const raw = await req.text();
  let body: Record<string, unknown> = {};
  try { body = raw.length < 1000 ? (JSON.parse(raw) ?? {}) : {}; } catch { /* sem detalhes do aparelho */ }
  const text = (k: string) => (typeof body[k] === 'string' ? (body[k] as string) : undefined);
  if (body.saiu === true) {
    await leaveVisit(await entryContext(false));
    return new Response(null, { status: 204 });
  }
  const open = await recordVisit(await entryContext(), {
    model: text('model'), system: text('system'), screen: text('screen'),
    lat: coord(head.get('x-vercel-ip-latitude'), 90), lon: coord(head.get('x-vercel-ip-longitude'), 180),
  });
  return new Response(null, { status: open ? 204 : 404, headers: { 'cache-control': 'no-store' } });
}
