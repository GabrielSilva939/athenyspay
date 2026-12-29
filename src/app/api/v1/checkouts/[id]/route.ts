import { withApiAuth, ok } from '@/lib/api';
import { getCheckout, serializeCheckout } from '@/lib/domain/checkout-api';
import { getPaymentChecked } from '@/lib/domain/payments';
import { AppError } from '@/lib/util';

export const dynamic = 'force-dynamic';

/** GET /api/v1/checkouts/:id: situação do pedido e os dados que o comprador preencheu. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return withApiAuth(req, async ({ merchant, storeId }) => {
    let checkout = await getCheckout(id, merchant.id, storeId);
    if (checkout?.payment?.status === 'pending') {
      const now = await getPaymentChecked(checkout.payment.id);
      if (now && now.status !== 'pending') checkout = await getCheckout(id, merchant.id, storeId);
    }
    if (!checkout) throw new AppError('Checkout não encontrado.', 404, 'not_found');
    return ok(serializeCheckout(checkout));
  }, 'payments:read');
}
