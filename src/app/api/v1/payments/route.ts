import { withApiAuth, readJson, ok } from '@/lib/api';
import { phoneWithArea } from '@/lib/document';
import { AppError, parseDateParam } from '@/lib/util';
import { createPayment, listPayments, serializePayment, serializePaymentWithQr } from '@/lib/domain/payments';
import { chargeWithCoupon } from '@/lib/domain/growth';
import { getStore, markStoreError, markStoreOrder } from '@/lib/domain/stores';
import type { MerchantRow, PaymentStatus } from '@/lib/types';

export const dynamic = 'force-dynamic';

const STATUSES: PaymentStatus[] = ['pending', 'paid', 'expired', 'refunded'];

/** POST /api/v1/payments — cria uma cobrança Pix. Aceita Idempotency-Key. */
export async function POST(req: Request) {
  return withApiAuth(req, async ({ merchant, storeId }) => {
    try {
      const { payment, created } = await charge(req, merchant, storeId);
      if (storeId && created) await markStoreOrder(storeId);
      return ok(await serializePaymentWithQr(payment), created ? 201 : 200);
    } catch (err) {
      if (storeId && err instanceof AppError) await markStoreError(storeId, err.message);
      throw err;
    }
  }, 'payments:write');
}

async function charge(req: Request, merchant: MerchantRow, storeId: string | null) {
  const body = await readJson(req);
  if (!Number.isInteger(body.amount)) {
    throw new AppError('O campo "amount" deve ser um inteiro em centavos (ex.: 1050 = R$ 10,50).', 400, 'invalid_amount');
  }
  const customer = body.customer ?? {};
  const phone = phoneWithArea(customer.phone);
  const metadata = body.metadata && typeof body.metadata === 'object' ? (body.metadata as Record<string, string>) : null;
  const sentKey = req.headers.get('idempotency-key');
  if (sentKey && sentKey.length > 255) throw new AppError('Idempotency-Key muito longa.');
  // Duas lojas da mesma conta podem usar o mesmo número de pedido: uma nunca recebe a cobrança da outra.
  const idempotencyKey = sentKey && storeId ? `${storeId}:${sentKey}` : sentKey;

  const sentUrl = typeof body.postback_url === 'string' && body.postback_url.trim() ? body.postback_url : null;
  const postbackUrl = sentUrl ?? (storeId ? ((await getStore(merchant.id, storeId))?.postbackUrl ?? null) : null);
  const externalReference = typeof body.external_reference === 'string' ? body.external_reference.trim().slice(0, 120) : '';

  const couponCode = typeof body.coupon_code === 'string' ? body.coupon_code : null;
  return chargeWithCoupon(merchant.id, body.amount, couponCode, (finalAmount, couponMeta) =>
    createPayment(merchant, {
      amountCents: finalAmount,
      description: typeof body.description === 'string' ? body.description : null,
      customerName: String(customer.name ?? ''),
      customerEmail: customer.email ? String(customer.email) : null,
      customerDocument: customer.document ? String(customer.document) : null,
      metadata: { ...(metadata ?? {}), ...(phone ? { phone } : {}), ...(externalReference ? { external_reference: externalReference } : {}), ...couponMeta },
      postbackUrl,
      idempotencyKey,
      storeId,
      keepSale: true,
      actor: { type: 'api' },
    }),
  );
}

/** GET /api/v1/payments?status=paid&limit=20&created_from=2026-12-01&created_to=2026-12-31 */
export async function GET(req: Request) {
  return withApiAuth(req, async ({ merchant, storeId }) => {
    const url = new URL(req.url);
    const status = url.searchParams.get('status') ?? '';
    if (status && !STATUSES.includes(status as PaymentStatus)) throw new AppError('Status inválido.');
    const limit = Math.min(Number(url.searchParams.get('limit') ?? 20) || 20, 100);
    const from = url.searchParams.get('created_from');
    const to = url.searchParams.get('created_to');
    const createdFrom = from ? parseDateParam(from, 'created_from', false) : undefined;
    const createdTo = to ? parseDateParam(to, 'created_to', true) : undefined;
    const rows = await listPayments({ merchantId: merchant.id, storeId, status: status as PaymentStatus | '', limit, createdFrom, createdTo });
    return ok({ object: 'list', data: rows.map(serializePayment) });
  }, 'payments:read');
}
