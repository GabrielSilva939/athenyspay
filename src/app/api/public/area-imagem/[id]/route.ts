import { getAreaImage } from '@/lib/domain/area';

export const dynamic = 'force-dynamic';

/** Banner e capas da área de membros. Cada envio ganha um id novo, então pode ficar em cache. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^aim_[a-f0-9]{24}$/.test(id)) return new Response('Not found', { status: 404 });
  const img = await getAreaImage(id);
  if (!img) return new Response('Not found', { status: 404 });
  return new Response(Buffer.from(img.data, 'base64'), {
    headers: { 'content-type': img.mime, 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' },
  });
}
