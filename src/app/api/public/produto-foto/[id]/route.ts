import { getPhotoFile } from '@/lib/domain/physical';

export const dynamic = 'force-dynamic';

/** Foto pública do produto. Cada envio ganha um id novo, então pode ficar em cache. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^pht_[a-f0-9]{24}$/.test(id)) return new Response('Not found', { status: 404 });
  const img = await getPhotoFile(id);
  if (!img) return new Response('Not found', { status: 404 });
  return new Response(Buffer.from(img.data, 'base64'), {
    headers: {
      'content-type': img.mime,
      'cache-control': 'public, max-age=31536000, s-maxage=31536000, immutable',
      'x-content-type-options': 'nosniff',
    },
  });
}
