import { getActiveAccess, getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { getKycItems, KYC_MAX_BYTES, submitKycFile, type KycItem } from '@/lib/domain/kyc';
import { openKycLink } from '@/lib/domain/kyc-link';
import { hasPermission } from '@/lib/permissions';
import type { MerchantRow } from '@/lib/types';
import { AppError, errorMessage } from '@/lib/util';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
/** Só a situação de cada documento: nada do conteúdo nem do nome do arquivo. */
const states = (items: KycItem[]) => ({ items: items.filter((i) => i.required).map((i) => ({ kind: i.kind, state: i.state })) });

async function fromSession(): Promise<{ merchant: MerchantRow; userId: string } | null> {
  const user = await getCurrentUser();
  const access = user && (await getActiveAccess(user.id));
  if (!user || !access || !hasPermission(access.role, 'settings.manage')) return null;
  const merchant = await db().first<MerchantRow>('SELECT * FROM merchants WHERE id = ?', [access.merchantId]);
  return merchant ? { merchant, userId: user.id } : null;
}

/** GET: situação dos documentos, para o computador acompanhar as fotos que chegam do celular. */
export async function GET() {
  const who = await fromSession();
  return who ? reply(states(await getKycItems(who.merchant))) : reply({ error: 'Entre na sua conta de novo.' }, 401);
}

/** POST: um documento por vez, pela sessão do painel ou pelo link do QR Code. */
export async function POST(req: Request) {
  try {
    if (Number(req.headers.get('content-length') ?? 0) > KYC_MAX_BYTES + 64 * 1024) throw new AppError('Arquivo acima de 1 MB. Envie uma foto menor ou um PDF comprimido.', 413);
    const fd = await req.formData();
    const token = String(fd.get('token') ?? '');
    const who = token ? await openKycLink(token) : await fromSession();
    if (!who) return reply({ error: token ? 'Este QR Code venceu. Gere outro no computador.' : 'Entre na sua conta de novo.' }, 401);
    const file = fd.get('file');
    if (!(file instanceof File)) throw new AppError('Escolha um arquivo.');
    const items = await submitKycFile(who.merchant, String(fd.get('kind') ?? ''), file.name, Buffer.from(await file.arrayBuffer()), who.userId, token ? 'celular' : 'painel');
    return reply(states(items));
  } catch (err) {
    if (!(err instanceof AppError)) console.error('Envio de documento falhou:', err instanceof Error ? err.message : 'erro');
    return reply({ error: err instanceof AppError ? errorMessage(err) : 'Não foi possível enviar agora. Tente de novo.' }, err instanceof AppError ? err.status : 500);
  }
}
