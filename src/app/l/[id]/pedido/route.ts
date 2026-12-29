import { BUYER_COOKIE, BUYER_MAX_AGE, packHandoff, publicQuery, readBuyer } from '@/lib/handoff';

export const dynamic = 'force-dynamic';

const MAX_BODY = 16_000;

function toCheckout(req: Request, id: string, cookie?: string): Response {
  const headers = new Headers({ Location: `/l/${encodeURIComponent(id)}${publicQuery(new URL(req.url).searchParams)}`, 'Cache-Control': 'no-store' });
  if (cookie) headers.set('Set-Cookie', cookie);
  return new Response(null, { status: 303, headers });
}

/**
 * POST /l/<link>/pedido: a página da loja envia aqui o formulário que o comprador já preencheu e ele cai no checkout com tudo pronto.
 * Dado que não dá para ler não impede a compra: o checkout abre e pergunta.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return toCheckout(req, id);
  const buyer = await req
    .formData()
    .then((fd) => readBuyer(fd.entries()))
    .catch(() => null);
  const path = `/l/${encodeURIComponent(id)}`;
  const flags = `Path=${path}; HttpOnly; SameSite=Lax${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`;
  // Sem dados novos, apaga os de uma visita anterior.
  return toCheckout(req, id, buyer ? `${BUYER_COOKIE}=${packHandoff(buyer)}; Max-Age=${BUYER_MAX_AGE}; ${flags}` : `${BUYER_COOKIE}=; Max-Age=0; ${flags}`);
}

/** Aberto direto no navegador: vai para o checkout normal. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return toCheckout(req, (await params).id);
}
