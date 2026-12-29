import { withApiAuth, ok } from '@/lib/api';
import { AppError } from '@/lib/util';
import { getPaymentForMerchantChecked, serializePaymentWithQr } from '@/lib/domain/payments';

export const dynamic = 'force-dynamic';

/** GET /api/v1/payments/:id */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return withApiAuth(req, async ({ merchant, storeId }) => {
    const payment = await getPaymentForMerchantChecked(merchant.id, id, storeId);
    if (!payment) throw new AppError('Cobrança não encontrada.', 404, 'not_found');
    return ok(await serializePaymentWithQr(payment));
  }, 'payments:read');
}
