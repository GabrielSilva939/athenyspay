import { NextResponse } from 'next/server';
import { getActiveAccess, getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { kickDueWork } from '@/lib/domain/due-work';

export const dynamic = 'force-dynamic';

export type PanelEventKind = 'sale_paid' | 'sale_pending' | 'withdrawal_requested' | 'withdrawal_approved' | 'withdrawal_paid' | 'withdrawal_rejected';
export type PanelEvent = { key: string; kind: PanelEventKind; amount_cents: number; at: string };

const WITHDRAWAL_KIND: Record<string, PanelEventKind> = {
  approved: 'withdrawal_approved',
  paid: 'withdrawal_paid',
  rejected: 'withdrawal_rejected',
};

/**
 * Eventos novos depois de `desde`, para os avisos do painel aberto: venda aprovada (com som),
 * venda pendente (Pix gerado) e saques (solicitado, aprovado, realizado, recusado).
 */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Faça login.' }, { status: 401 });
  const access = await getActiveAccess(user.id);
  const now = new Date().toISOString();
  if (!access) return NextResponse.json({ now, sales: [], events: [] });
  const raw = new URL(req.url).searchParams.get('desde') ?? '';
  const since = Number.isNaN(Date.parse(raw)) ? new Date(Date.now() - 60_000).toISOString() : new Date(Math.max(Date.parse(raw), Date.now() - 10 * 60_000)).toISOString();
  const m = access.merchantId;
  await kickDueWork();

  const [paid, pending, wNew, wChanged] = await Promise.all([
    db().all<{ id: string; amount_cents: number; fee_cents: number; paid_at: string }>(
      `SELECT id, amount_cents, fee_cents, paid_at FROM payments
       WHERE merchant_id = ? AND status = 'paid' AND paid_at > ? AND paid_at <= ? ORDER BY paid_at ASC LIMIT 10`,
      [m, since, now],
    ),
    db().all<{ id: string; amount_cents: number; created_at: string }>(
      `SELECT id, amount_cents, created_at FROM payments
       WHERE merchant_id = ? AND created_at > ? AND created_at <= ? ORDER BY created_at ASC LIMIT 10`,
      [m, since, now],
    ),
    db().all<{ id: string; amount_cents: number; created_at: string }>(
      `SELECT id, amount_cents, created_at FROM withdrawals
       WHERE merchant_id = ? AND created_at > ? AND created_at <= ? ORDER BY created_at ASC LIMIT 10`,
      [m, since, now],
    ),
    db().all<{ id: string; amount_cents: number; status: string; updated_at: string }>(
      `SELECT id, amount_cents, status, updated_at FROM withdrawals
       WHERE merchant_id = ? AND status IN ('approved', 'paid', 'rejected') AND updated_at > ? AND updated_at <= ? ORDER BY updated_at ASC LIMIT 10`,
      [m, since, now],
    ),
  ]);

  const events: PanelEvent[] = [
    ...pending.map((p) => ({ key: `pending:${p.id}`, kind: 'sale_pending' as const, amount_cents: p.amount_cents, at: p.created_at })),
    ...paid.map((p) => ({ key: `payment:${p.id}`, kind: 'sale_paid' as const, amount_cents: p.amount_cents - p.fee_cents, at: p.paid_at })),
    ...wNew.map((w) => ({ key: `withdrawal:${w.id}:requested`, kind: 'withdrawal_requested' as const, amount_cents: w.amount_cents, at: w.created_at })),
    ...wChanged.map((w) => ({ key: `withdrawal:${w.id}:${w.status}`, kind: WITHDRAWAL_KIND[w.status], amount_cents: w.amount_cents, at: w.updated_at })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  return NextResponse.json(
    // `sales` continua para abas abertas com a versão anterior do painel.
    { now, events, sales: paid.map((s) => ({ id: s.id, net_cents: s.amount_cents - s.fee_cents, paid_at: s.paid_at })) },
    { headers: { 'cache-control': 'no-store' } },
  );
}
