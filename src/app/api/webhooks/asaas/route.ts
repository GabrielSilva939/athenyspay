import { ASAAS_DISPUTES, ASAAS_PAID, asaasConfigFromEnv, verifyAsaasWebhook } from '@/lib/providers/asaas';
import { confirmProviderCharge, recordProviderDispute } from '@/lib/domain/payments';

export const dynamic = 'force-dynamic';

/** Avisos do Asaas. O aviso só diz que algo mudou: o pagamento é conferido na API dele antes da baixa. */
export async function POST(req: Request) {
  const cfg = asaasConfigFromEnv();
  if (!cfg || !verifyAsaasWebhook(cfg.apiKey, req.headers.get('asaas-access-token'))) return new Response(null, { status: 401 });
  const raw = await req.text();
  if (raw.length > 100_000) return new Response(null, { status: 413 });
  try {
    const { event, payment } = JSON.parse(raw) as { event?: string; payment?: { pixQrCodeId?: string | null } };
    const id = payment?.pixQrCodeId;
    if (typeof id === 'string' && event) {
      if (event === ASAAS_PAID) await confirmProviderCharge('asaas', id);
      else if (ASAAS_DISPUTES.includes(event)) await recordProviderDispute('asaas', id, event);
    }
    // O Asaas só aceita 200: qualquer outra resposta conta como falha, e 15 seguidas param a fila.
    return new Response(null, { status: 200 });
  } catch (err) {
    console.error('Aviso do Asaas não processado', err instanceof Error ? err.message : '');
    return new Response(null, { status: 503 });
  }
}
