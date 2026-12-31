import Link from 'next/link';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { HUB } from '@/lib/domain/hub';
import { manualPayoutsOn } from '@/lib/domain/settings';
import { CopyButton, SubmitButton } from '@/components/client-ui';
import { Seg } from '@/components/seg';
import { HubConfirm } from '@/components/hub-confirm';
import { Empty, Flash, PageHead, WithdrawalBadge } from '@/components/ui';
import { formatBRL, formatDateTime } from '@/lib/util';
import type { WithdrawalRow } from '@/lib/types';
import { manualPayoutsAction, reviewWithdrawalAction } from '../../actions';

export const dynamic = 'force-dynamic';

const FILTERS = [['', 'Em aberto'], ['paid', 'Pagos'], ['rejected', 'Recusados']] as const;
type Row = WithdrawalRow & { brand_name: string; balance: number; fee: number };

function Act({ id, op, children, className, pendingLabel }: { id: string; op: string; children: React.ReactNode; className: string; pendingLabel: string }) {
  return (
    <form action={reviewWithdrawalAction}>
      <input type="hidden" name="id" value={id} /><input type="hidden" name="op" value={op} />
      <SubmitButton className={className} pendingLabel={pendingLabel}>{children}</SubmitButton>
    </form>
  );
}

export default async function HubWithdrawals({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string; status?: string }> }) {
  const me = await requireAdmin();
  const sp = await searchParams;
  const status = FILTERS.find(([v]) => v === sp.status)?.[0] ?? '';
  const [rows, totals, manual] = await Promise.all([
    db().all<Row>(
      `SELECT w.*, m.brand_name, (SELECT COALESCE(SUM(amount_cents), 0) FROM ledger_entries l WHERE l.merchant_id = w.merchant_id) AS balance,
              COALESCE((SELECT -f.amount_cents FROM ledger_entries f WHERE f.type = 'fee' AND f.ref_id = w.id || ':wfee'), 0) AS fee
         FROM withdrawals w JOIN merchants m ON m.id = w.merchant_id
        WHERE ${status ? 'w.status = ?' : `w.status IN ('requested', 'approved')`}
        ORDER BY ${status ? 'w.updated_at DESC' : `w.status = 'requested' DESC, w.created_at`} LIMIT 200`,
      status ? [status] : [],
    ),
    db().first<{ asked: number; ready: number; paid: number }>(
      `SELECT COALESCE(SUM(CASE WHEN status = 'requested' THEN amount_cents END), 0) AS asked, COALESCE(SUM(CASE WHEN status = 'approved' THEN amount_cents END), 0) AS ready,
              COALESCE(SUM(CASE WHEN status = 'paid' THEN amount_cents END), 0) AS paid FROM withdrawals`,
    ),
    manualPayoutsOn(),
  ]);

  return (
    <>
      <PageHead title="Saques" description="Aprove, envie o Pix pela conta da adquirente e marque como pago." />
      <Flash ok={sp.ok} erro={sp.erro} />
      <div className="hub-line">
        <span><b>Sellers podem pedir saque: {manual ? 'sim' : 'não'}</b><small>{manual ? 'Cada pedido espera você enviar o Pix e marcar como pago.' : 'As adquirentes ainda não enviam saque sozinhas. Ligue se vocês forem enviar o Pix à mão.'}</small></span>
        <form action={manualPayoutsAction} className="row">
          <input type="hidden" name="on" value={manual ? '0' : '1'} />
          {manual ? null : <HubConfirm userId={me.id} mini />}
          <SubmitButton className={manual ? 'btn-sm' : 'btn-sm btn-primary'} pendingLabel="Salvando…">{manual ? 'Pausar pedidos' : 'Liberar pedidos'}</SubmitButton>
        </form>
      </div>
      <dl className="hub-nums">
        <div><dt>Esperando aprovação</dt><dd>{formatBRL(Number(totals?.asked ?? 0))}</dd></div>
        <div className="gold"><dt>Aprovado, falta enviar</dt><dd>{formatBRL(Number(totals?.ready ?? 0))}</dd></div>
        <div><dt>Já pago</dt><dd>{formatBRL(Number(totals?.paid ?? 0))}</dd></div>
      </dl>
      <div className="hub-tools"><Seg as="nav" aria-label="Situação">{FILTERS.map(([v, label]) => <Link key={v} href={`${HUB}/saques${v ? `?status=${v}` : ''}`} className={v === status ? 'on' : ''}>{label}</Link>)}</Seg></div>
      {rows.length ? rows.map((w) => (
        <article className="hub-wd" key={w.id} id={w.id}>
          <div><b>{formatBRL(w.amount_cents)}</b><small>taxa {formatBRL(Number(w.fee))} já descontada do saldo</small></div>
          <div><Link href={`${HUB}/sellers/${w.merchant_id}`}>{w.brand_name}</Link><small>{formatDateTime(w.created_at)} · saldo depois do saque {formatBRL(Number(w.balance))}</small></div>
          <div><span className="mono">{w.pix_key}</span> <CopyButton text={w.pix_key} label="Copiar chave" /></div>
          {w.status === 'requested' || w.status === 'approved' ? (
            <div className="row">
              {w.status === 'requested' ? <Act id={w.id} op="approve" className="btn-sm btn-primary" pendingLabel="Aprovando…">Aprovar</Act> : <Act id={w.id} op="paid" className="btn-sm btn-primary" pendingLabel="Salvando…">Já enviei o Pix</Act>}
              <details className="hub-no">
                <summary>Recusar</summary>
                <form action={reviewWithdrawalAction} className="row">
                  <input type="hidden" name="id" value={w.id} /><input type="hidden" name="op" value="reject" />
                  <input name="note" required minLength={3} maxLength={300} placeholder="Motivo para o seller" aria-label="Motivo da recusa" />
                  <SubmitButton className="btn-sm btn-danger" pendingLabel="Recusando…">Recusar e devolver</SubmitButton>
                </form>
              </details>
            </div>
          ) : <div><WithdrawalBadge status={w.status} /><small>{w.review_note ?? formatDateTime(w.updated_at)}</small></div>}
        </article>
      )) : <Empty>{status ? 'Nenhum saque aqui.' : 'Nenhum saque em aberto.'}</Empty>}
    </>
  );
}
