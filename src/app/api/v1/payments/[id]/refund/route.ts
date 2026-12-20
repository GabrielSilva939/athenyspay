import { withApiAuth, ok } from '@/lib/api';
import { refundPayment, serializePayment } from '@/lib/domain/payments';

export const dynamic = 'force-dynamic';

/** POST /api/v1/payments/:id/refund — reembolso total de uma cobrança paga. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return withApiAuth(req, async ({ merchant, keyId }) => {
    const payment = await refundPayment(merchant, id, { type: 'api', id: keyId });
    return ok(serializePayment(payment));
  }, 'payments:write');
}
