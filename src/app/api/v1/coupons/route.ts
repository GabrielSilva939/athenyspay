import { withApiAuth, readJson, ok } from '@/lib/api';
import { AppError } from '@/lib/util';
import { createCoupon, listCoupons, type CouponRow } from '@/lib/domain/growth';

export const dynamic = 'force-dynamic';

function present(c: CouponRow) {
  return {
    id: c.id,
    object: 'coupon',
    code: c.code,
    type: c.percent_off !== null ? 'percent' : 'amount',
    percent_off: c.percent_off,
    amount_off_cents: c.amount_off_cents,
    max_uses: c.max_uses,
    uses: c.uses,
    expires_at: c.expires_at,
    active: c.active === 1,
    created_at: c.created_at,
  };
}

/** GET /api/v1/coupons — lista os cupons do lojista. */
export async function GET(req: Request) {
  return withApiAuth(req, async ({ merchant }) => {
    const rows = await listCoupons(merchant.id);
    return ok({ object: 'list', data: rows.map(present) });
  }, 'coupons:read');
}

/**
 * POST /api/v1/coupons
 * { "code": "BEMVINDO10", "type": "percent", "percent_off": 10, "max_uses": 100, "expires_at": "2026-12-31" }
 * ou { "code": "FIXO25", "type": "amount", "amount_off_cents": 2500 }
 */
export async function POST(req: Request) {
  return withApiAuth(req, async ({ merchant, keyId }) => {
    const body = await readJson(req);
    if (body.type !== 'percent' && body.type !== 'amount') {
      throw new AppError('O campo "type" deve ser "percent" ou "amount".', 400, 'invalid_coupon');
    }
    const value =
      body.type === 'percent'
        ? String(body.percent_off ?? '')
        : Number.isInteger(body.amount_off_cents)
          ? (body.amount_off_cents / 100).toFixed(2)
          : '';
    const id = await createCoupon(
      merchant.id,
      {
        code: String(body.code ?? ''),
        kind: body.type,
        value,
        maxUses: body.max_uses != null ? String(body.max_uses) : null,
        expiresAt: body.expires_at ? String(body.expires_at) : null,
      },
      keyId,
    );
    const created = (await listCoupons(merchant.id)).find((c) => c.id === id);
    return ok(created ? present(created) : { id }, 201);
  }, 'coupons:write');
}
