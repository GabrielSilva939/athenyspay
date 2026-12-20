import { withApiAuth, readJson, ok } from '@/lib/api';
import { AppError, appUrl } from '@/lib/util';
import { createPaymentLink, listPaymentLinks } from '@/lib/domain/links';
import { db } from '@/lib/db';
import type { PaymentLinkRow } from '@/lib/types';

export const dynamic = 'force-dynamic';

function present(l: PaymentLinkRow) {
  return {
    id: l.id,
    object: 'payment_link',
    name: l.name,
    description: l.description,
    amount_cents: l.amount_cents,
    active: l.active === 1,
    url: `${appUrl()}/l/${l.id}`,
    created_at: l.created_at,
  };
}

/** GET /api/v1/payment-links: lista os links de pagamento (checkouts). */
export async function GET(req: Request) {
  return withApiAuth(req, async ({ merchant }) => {
    const rows = await listPaymentLinks(merchant.id);
    return ok({ object: 'list', data: rows.map(present) });
  }, 'links:read');
}

/** POST /api/v1/payment-links  { "name": "Mentoria", "amount_cents": 49700, "description": "opcional" } */
export async function POST(req: Request) {
  return withApiAuth(req, async ({ merchant, keyId }) => {
    const body = await readJson(req);
    const amount = Number(body.amount_cents);
    if (!Number.isInteger(amount)) throw new AppError('"amount_cents" deve ser um inteiro em centavos.', 400, 'invalid_amount');
    const id = await createPaymentLink(merchant.id, String(body.name ?? ''), String(body.description ?? ''), amount, keyId);
    const row = await db().first<PaymentLinkRow>('SELECT * FROM payment_links WHERE id = ?', [id]);
    return ok(present(row!), 201);
  }, 'links:write');
}
