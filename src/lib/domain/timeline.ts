import { db } from '../db';

export type TimelineItem = {
  at: string;
  title: string;
  detail: string | null;
  tone: 'neutral' | 'ok' | 'warn' | 'danger';
  source: 'evento' | 'ledger' | 'webhook';
};

type AuditRow = { action: string; actor_type: string; created_at: string; details: string | null };
type LedgerRow = { type: string; amount_cents: number; description: string | null; created_at: string };
type DeliveryRow = { event: string; status: string; attempts: number; last_status_code: number | null; last_error: string | null; created_at: string; delivered_at: string | null; endpoint_url: string };

const money = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const ACTOR: Record<string, string> = { api: 'via API', merchant: 'pelo painel', system: 'pelo sistema', public: 'pelo checkout' };

function auditItem(a: AuditRow): TimelineItem {
  let d: Record<string, unknown> = {};
  try {
    d = a.details ? (JSON.parse(a.details) as Record<string, unknown>) : {};
  } catch {
    d = {};
  }
  const actor = ACTOR[a.actor_type] ?? a.actor_type;
  switch (a.action) {
    case 'payment.created':
      return { at: a.created_at, title: 'Cobrança criada', detail: `${actor}${d.amountCents ? ` · ${money(Number(d.amountCents))}` : ''}`, tone: 'neutral', source: 'evento' };
    case 'payment.paid':
      return {
        at: a.created_at,
        title: 'Pagamento confirmado',
        detail: d.source === 'simulation' ? 'Confirmado por simulação (ambiente de testes)' : 'Confirmado pelo Pix',
        tone: 'ok',
        source: 'evento',
      };
    case 'payment.expired':
      return { at: a.created_at, title: 'Cobrança expirou', detail: 'Prazo do Pix encerrado sem pagamento', tone: 'warn', source: 'evento' };
    case 'payment.refunded':
      return { at: a.created_at, title: 'Reembolso registrado', detail: actor, tone: 'danger', source: 'evento' };
    default:
      return { at: a.created_at, title: a.action, detail: actor, tone: 'neutral', source: 'evento' };
  }
}

const LEDGER_TITLE: Record<string, string> = {
  payment: 'Valor creditado no saldo',
  fee: 'Taxa descontada',
  refund: 'Valor debitado por reembolso',
};

/** Linha do tempo completa de uma cobrança: eventos, lançamentos financeiros e entregas de webhook, em ordem cronológica. */
export async function getPaymentTimeline(merchantId: string, paymentId: string): Promise<TimelineItem[]> {
  const audits = await db().all<AuditRow>(
    'SELECT action, actor_type, created_at, details FROM audit_logs WHERE target = ? AND merchant_id = ?',
    [paymentId, merchantId],
  );
  const ledger = await db().all<LedgerRow>(
    'SELECT type, amount_cents, description, created_at FROM ledger_entries WHERE ref_id = ? AND merchant_id = ?',
    [paymentId, merchantId],
  );
  const deliveries = await db().all<DeliveryRow>(
    `SELECT d.event, d.status, d.attempts, d.last_status_code, d.last_error, d.created_at, d.delivered_at, e.url AS endpoint_url
     FROM webhook_deliveries d JOIN webhook_endpoints e ON e.id = d.endpoint_id
     WHERE d.payment_id = ? AND d.merchant_id = ?`,
    [paymentId, merchantId],
  );

  const items: TimelineItem[] = audits.map(auditItem);
  for (const l of ledger) {
    const title = LEDGER_TITLE[l.type] ?? 'Lançamento';
    items.push({ at: l.created_at, title, detail: `${money(l.amount_cents)}${l.description ? ` · ${l.description}` : ''}`, tone: l.amount_cents < 0 ? 'warn' : 'ok', source: 'ledger' });
  }
  for (const d of deliveries) {
    const ok = d.status === 'delivered';
    items.push({
      at: ok && d.delivered_at ? d.delivered_at : d.created_at,
      title: `Webhook ${d.event}: ${ok ? 'entregue' : d.status === 'failed' ? 'falhou' : 'em nova tentativa'}`,
      detail: `${d.endpoint_url} · ${d.attempts} tentativa(s)${d.last_status_code ? ` · HTTP ${d.last_status_code}` : ''}${d.last_error ? ` · ${d.last_error}` : ''}`,
      tone: ok ? 'ok' : d.status === 'failed' ? 'danger' : 'warn',
      source: 'webhook',
    });
  }
  // Ordem cronológica crescente; em empate, eventos vêm antes de lançamentos e webhooks.
  const rank = { evento: 0, ledger: 1, webhook: 2 } as const;
  return items.sort((a, b) => (a.at === b.at ? rank[a.source] - rank[b.source] : a.at < b.at ? -1 : 1));
}
