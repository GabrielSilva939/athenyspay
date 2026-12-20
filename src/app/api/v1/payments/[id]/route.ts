import { withApiAuth, ok } from '@/lib/api';
import { AppError } from '@/lib/util';
import { getPaymentForMerchant, serializePayment } from '@/lib/domain/payments';

export const dynamic = 'force-dynamic';

/** GET /api/v1/payments/:id */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return withApiAuth(req, async ({ merchant }) => {
    const payment = await getPaymentForMerchant(merchant.id, id);
    if (!payment) throw new AppError('Cobrança não encontrada.', 404, 'not_found');
    return ok(serializePayment(payment));
  }, 'payments:read');
}
