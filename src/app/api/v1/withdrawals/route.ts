import { withApiAuth, readJson, ok } from '@/lib/api';
import { AppError } from '@/lib/util';
import { db } from '@/lib/db';
import { requestWithdrawal } from '@/lib/domain/ledger';
import type { WithdrawalRow } from '@/lib/types';

export const dynamic = 'force-dynamic';

const present = (w: WithdrawalRow) => ({
  id: w.id,
  object: 'withdrawal',
  amount_cents: w.amount_cents,
  pix_key: w.pix_key,
  status: w.status,
  created_at: w.created_at,
  reviewed_at: w.reviewed_at,
});

/** POST /api/v1/withdrawals — solicita um saque (fica em análise). */
export async function POST(req: Request) {
  return withApiAuth(req, async ({ merchant }) => {
    const body = await readJson(req);
    if (!Number.isInteger(body.amount)) throw new AppError('O campo "amount" deve ser um inteiro em centavos.', 400, 'invalid_amount');
    const id = await requestWithdrawal(merchant, body.amount, String(body.pix_key ?? ''));
    const row = await db().first<WithdrawalRow>('SELECT * FROM withdrawals WHERE id = ?', [id]);
    return ok(present(row!), 201);
  }, 'withdrawals:write');
}

/** GET /api/v1/withdrawals */
export async function GET(req: Request) {
  return withApiAuth(req, async ({ merchant }) => {
    const rows = await db().all<WithdrawalRow>(
      'SELECT * FROM withdrawals WHERE merchant_id = ? ORDER BY created_at DESC LIMIT 100',
      [merchant.id],
    );
    return ok({ object: 'list', data: rows.map(present) });
  }, 'withdrawals:read');
}
