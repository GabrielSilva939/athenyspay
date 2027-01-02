import { db } from '@/lib/db';
import { pixQrPng } from '@/lib/domain/payments';
import { nowIso } from '@/lib/util';

export const dynamic = 'force-dynamic';

/** QR Code do Pix em imagem, para o bot mandar pelo endereço. Mostra o mesmo que a página /pay/<id>, só enquanto dá para pagar. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const row = await db().first<{ pix_code: string }>("SELECT pix_code FROM payments WHERE id = ? AND status = 'pending' AND expires_at > ?", [id, nowIso()]);
  if (!row) return new Response('Este Pix não está mais disponível.', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  return new Response(new Uint8Array(await pixQrPng(row.pix_code)), { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=60' } });
}
