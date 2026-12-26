import { errorResponse, ok } from '@/lib/api';
import { AppError } from '@/lib/util';
import { kickDueWork } from '@/lib/domain/due-work';
import { checkProviderPayment, getPaymentPublic } from '@/lib/domain/payments';

export const dynamic = 'force-dynamic';

/** GET público do status de uma cobrança (usado pelo checkout). Expõe apenas o necessário. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    await checkProviderPayment(id);
    const p = await getPaymentPublic(id);
    if (!p) throw new AppError('Cobrança não encontrada.', 404, 'not_found');
    await kickDueWork();
    return ok({ id: p.id, status: p.status, amount_cents: p.amount_cents, paid_at: p.paid_at });
  } catch (err) {
    return errorResponse(err);
  }
}
