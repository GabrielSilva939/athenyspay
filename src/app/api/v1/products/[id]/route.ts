import { withApiAuth, ok } from '@/lib/api';
import { AppError } from '@/lib/util';
import { getProduct } from '@/lib/domain/products';
import { presentProduct } from '../present';

export const dynamic = 'force-dynamic';

/** GET /api/v1/products/{id} */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return withApiAuth(req, async ({ merchant }) => {
    const p = await getProduct(merchant.id, id);
    if (!p) throw new AppError('Produto não encontrado.', 404, 'not_found');
    return ok(presentProduct(p));
  }, 'products:read');
}
