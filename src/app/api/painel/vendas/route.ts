import { NextResponse } from 'next/server';
import { getActiveAccess, getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';

export const dynamic = 'force-dynamic';

/** Vendas aprovadas depois de `desde` (para o aviso e o som de venda no painel aberto). */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Faça login.' }, { status: 401 });
  const access = await getActiveAccess(user.id);
  if (!access) return NextResponse.json({ sales: [], now: new Date().toISOString() });
  const raw = new URL(req.url).searchParams.get('desde') ?? '';
  const since = Number.isNaN(Date.parse(raw)) ? new Date(Date.now() - 60_000).toISOString() : new Date(Math.max(Date.parse(raw), Date.now() - 10 * 60_000)).toISOString();
  const now = new Date().toISOString();
  const sales = await db().all<{ id: string; amount_cents: number; fee_cents: number; paid_at: string }>(
    `SELECT id, amount_cents, fee_cents, paid_at FROM payments
     WHERE merchant_id = ? AND status = 'paid' AND paid_at > ? AND paid_at <= ? ORDER BY paid_at ASC LIMIT 10`,
    [access.merchantId, since, now],
  );
  return NextResponse.json(
    { now, sales: sales.map((s) => ({ id: s.id, net_cents: s.amount_cents - s.fee_cents, paid_at: s.paid_at })) },
    { headers: { 'cache-control': 'no-store' } },
  );
}
