import { elevaConfigFromEnv, verifyElevaSignature } from '@/lib/providers/eleva';
import { confirmProviderCharge, recordProviderDispute } from '@/lib/domain/payments';

export const dynamic = 'force-dynamic';

const CHARGE_EVENTS = new Set(['deposit.completed', 'transaction.failed']);
const DISPUTE_EVENTS = new Set(['transaction.refunded', 'transaction.chargeback', 'chargeback.opened', 'chargeback.won', 'chargeback.lost']);

/** Avisos da Eleva Payments. A assinatura prova quem enviou; o pagamento é conferido na API dela antes da baixa. */
export async function POST(req: Request) {
  const cfg = elevaConfigFromEnv();
  const raw = await req.text();
  if (!cfg || raw.length > 100_000 || !verifyElevaSignature(cfg.token, req.headers.get('x-webhook-signature-v2'), raw)) {
    return new Response(null, { status: 401 });
  }
  try {
    const { event, data } = JSON.parse(raw) as { event?: string; data?: { transaction_uuid?: string; transaction?: { uuid?: string } } };
    const id = data?.transaction_uuid ?? data?.transaction?.uuid;
    if (event && typeof id === 'string') {
      if (CHARGE_EVENTS.has(event)) await confirmProviderCharge('eleva', id);
      else if (DISPUTE_EVENTS.has(event)) await recordProviderDispute('eleva', id, event);
    }
    return new Response(null, { status: 204 });
  } catch (err) {
    // 503: a Eleva tenta de novo em 1 min, 5 min, 15 min, 1 h e 3 h.
    console.error('Aviso da Eleva não processado', err instanceof Error ? err.message : '');
    return new Response(null, { status: 503 });
  }
}
