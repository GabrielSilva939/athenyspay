import { withApiAuth, ok } from '@/lib/api';
import { AppError } from '@/lib/util';
import { simulationEnabled } from '@/lib/domain/settings';
import { getPaymentForMerchant, markPaid, serializePayment } from '@/lib/domain/payments';

export const dynamic = 'force-dynamic';

/** POST /api/v1/payments/:id/simulate — simula o pagamento Pix (somente ambiente de testes). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return withApiAuth(req, async ({ merchant, storeId }) => {
    if (!simulationEnabled()) {
      throw new AppError('Simulação de pagamento desativada neste ambiente.', 403, 'simulation_disabled');
    }
    const payment = await getPaymentForMerchant(merchant.id, id, storeId);
    if (!payment) throw new AppError('Cobrança não encontrada.', 404, 'not_found');
    await markPaid(payment.id, 'simulation');
    const updated = await getPaymentForMerchant(merchant.id, id);
    return ok(serializePayment(updated!));
  }, 'payments:write');
}
