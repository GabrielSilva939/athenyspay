import { withApiAuth, ok } from '@/lib/api';
import { listProducts } from '@/lib/domain/products';
import { presentProduct } from './present';

export const dynamic = 'force-dynamic';

/** GET /api/v1/products: lista os produtos da loja, com o link do checkout de cada um. */
export async function GET(req: Request) {
  return withApiAuth(req, async ({ merchant }) => {
    const rows = await listProducts(merchant.id);
    return ok({ object: 'list', data: rows.map(presentProduct) });
  }, 'products:read');
}
