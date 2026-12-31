import { confirmProviderCharge, recordProviderDispute } from '../domain/payments';
import { ELEVA_ROUTES, elevaConfigFromEnv, verifyElevaSignature } from './eleva';

const CHARGE_EVENTS = new Set(['deposit.completed', 'transaction.failed']);
const DISPUTE_EVENTS = new Set(['transaction.refunded', 'transaction.chargeback', 'chargeback.opened', 'chargeback.won', 'chargeback.lost']);

/** Avisos de uma conta da Eleva. A assinatura, com o token dessa mesma conta, prova quem enviou; o pagamento é conferido na API dela antes da baixa. */
export async function handleElevaWebhook(route: string, req: Request): Promise<Response> {
  if (!Object.hasOwn(ELEVA_ROUTES, route)) return new Response(null, { status: 404 });
  const cfg = elevaConfigFromEnv(process.env, route);
  const raw = await req.text();
  if (!cfg || raw.length > 100_000 || !verifyElevaSignature(cfg.token, req.headers.get('x-webhook-signature-v2'), raw)) {
    console.error(`Aviso da Eleva (${route}) recusado: ${!cfg ? 'conta sem chaves' : raw.length > 100_000 ? 'grande demais' : req.headers.get('x-webhook-signature-v2') ? 'assinatura não confere' : 'sem assinatura'}`);
    return new Response(null, { status: 401 });
  }
  try {
    const { event, data } = JSON.parse(raw) as { event?: string; data?: { transaction_uuid?: string; transaction?: { uuid?: string } } };
    const id = data?.transaction_uuid ?? data?.transaction?.uuid;
    if (event && typeof id === 'string') {
      if (CHARGE_EVENTS.has(event)) await confirmProviderCharge(route, id);
      else if (DISPUTE_EVENTS.has(event)) await recordProviderDispute(route, id, event);
    }
    return new Response(null, { status: 204 });
  } catch (err) {
    // 503: a Eleva tenta de novo em 1 min, 5 min, 15 min, 1 h e 3 h.
    console.error(`Aviso da Eleva (${route}) não processado`, err instanceof Error ? err.message : '');
    return new Response(null, { status: 503 });
  }
}
