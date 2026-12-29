import { withApiAuth, readJson, ok } from '@/lib/api';
import { createCheckout, serializeCheckout } from '@/lib/domain/checkout-api';

export const dynamic = 'force-dynamic';

/** POST /api/v1/checkouts: a loja envia o pedido e recebe o endereço do checkout. */
export async function POST(req: Request) {
  return withApiAuth(req, async ({ merchant, storeId }) => ok(serializeCheckout(await createCheckout(merchant, await readJson(req), storeId)), 201), 'payments:write');
}
