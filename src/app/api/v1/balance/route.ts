import { withApiAuth, ok } from '@/lib/api';
import { getAvailableBalanceCents, getBalanceCents, heldCents, listLedger } from '@/lib/domain/ledger';

export const dynamic = 'force-dynamic';

/** GET /api/v1/balance — saldo disponível (já liberado), saldo total, valor em prazo e últimos lançamentos. */
export async function GET(req: Request) {
  return withApiAuth(req, async ({ merchant }) => {
    const balance = await getBalanceCents(merchant.id);
    const available = await getAvailableBalanceCents(merchant.id);
    const held = await heldCents(merchant.id);
    const entries = await listLedger(merchant.id, 20);
    return ok({
      object: 'balance',
      currency: 'BRL',
      available_cents: available,
      balance_cents: balance,
      pending_release_cents: held,
      entries: entries.map((e) => ({
        id: e.id,
        type: e.type,
        amount_cents: e.amount_cents,
        description: e.description,
        created_at: e.created_at,
      })),
    });
  }, 'balance:read');
}
