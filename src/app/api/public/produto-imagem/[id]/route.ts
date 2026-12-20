import { getProductImage } from '@/lib/domain/product-shell';

export const dynamic = 'force-dynamic';

/** Imagem pública do produto (aparece no checkout). O ?v= da URL muda a cada troca, então pode ficar em cache. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^prd_[a-f0-9]{24}$/.test(id)) return new Response('Not found', { status: 404 });
  const img = await getProductImage(id);
  if (!img) return new Response('Not found', { status: 404 });
  return new Response(Buffer.from(img.data, 'base64'), {
    headers: {
      'content-type': img.mime,
      'cache-control': 'public, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
    },
  });
}
