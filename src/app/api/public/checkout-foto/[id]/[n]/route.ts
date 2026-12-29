import { getCheckout } from '@/lib/domain/checkout-api';
import { assertSafeWebhookUrl } from '@/lib/domain/webhooks';

export const dynamic = 'force-dynamic';

const MAX_BYTES = 4_000_000;
const TYPES = /^image\/(png|jpeg|webp|avif|gif)$/;

/**
 * Foto do produto que está no site da loja, entregue pelo endereço do checkout: sem isso, o navegador não deixa a
 * animação usar a imagem. Só abre endereços que vieram no pedido. Se não der para trazer, o navegador busca direto na loja.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; n: string }> }) {
  const { id, n } = await params;
  const image = /^\d{1,2}$/.test(n) ? (await getCheckout(id))?.order.items[Number(n)]?.image : null;
  if (!image) return new Response(null, { status: 404 });
  try {
    const res = await fetch(assertSafeWebhookUrl(image), { redirect: 'error', signal: AbortSignal.timeout(8000) });
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (res.ok && res.body && TYPES.test(type) && Number(res.headers.get('content-length') ?? 0) <= MAX_BYTES) {
      const parts: Uint8Array[] = [];
      let size = 0;
      for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
        size += part.length;
        if (size > MAX_BYTES) throw new Error('imagem grande demais');
        parts.push(part);
      }
      return new Response(Buffer.concat(parts), { headers: { 'Content-Type': type, 'Cache-Control': 'public, max-age=86400', 'Content-Security-Policy': "default-src 'none'" } });
    }
  } catch {
    /* cai no endereço original */
  }
  return new Response(null, { status: 302, headers: { Location: image, 'Cache-Control': 'no-store' } });
}
