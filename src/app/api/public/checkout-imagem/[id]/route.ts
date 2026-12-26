import { getCheckoutImage } from '@/lib/domain/images';

export const dynamic = 'force-dynamic';

/** Imagem pública do checkout. Cada envio ganha um id novo, então pode ficar em cache. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^img_[a-f0-9]{24}$/.test(id)) return new Response('Not found', { status: 404 });
  const img = await getCheckoutImage(id);
  if (!img) return new Response('Not found', { status: 404 });
  return new Response(Buffer.from(img.data, 'base64'), {
    headers: {
      'content-type': img.mime,
      'cache-control': 'public, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
    },
  });
}
