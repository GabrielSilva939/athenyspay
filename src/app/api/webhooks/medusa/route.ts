import { medusaConfigFromEnv, verifyMedusaPostback } from '@/lib/providers/medusa';
import { confirmProviderCharge, recordProviderDispute } from '@/lib/domain/payments';

export const dynamic = 'force-dynamic';

/** Avisos da Medusa Payments. O aviso só diz que algo mudou: o pagamento é conferido na API dela antes da baixa. */
export async function POST(req: Request) {
  const cfg = medusaConfigFromEnv();
  if (!cfg || !verifyMedusaPostback(cfg.apiKey, new URL(req.url).searchParams)) {
    console.error(`Aviso da Medusa recusado: ${cfg ? 'endereço não confere' : 'sem chave'}`);
    return new Response(null, { status: 401 });
  }
  const raw = await req.text();
  if (raw.length > 100_000) return new Response(null, { status: 413 });
  try {
    const { evento, dados } = JSON.parse(raw) as { evento?: string; dados?: { vendaId?: string } };
    if (typeof dados?.vendaId === 'string') {
      if (evento === 'payment.approved') await confirmProviderCharge('medusa', dados.vendaId);
      else if (evento === 'payment.refunded') await recordProviderDispute('medusa', dados.vendaId, evento);
    }
    return new Response(null, { status: 204 });
  } catch (err) {
    // 503: a Medusa tenta de novo em 30 segundos e em 2 minutos. Depois disso, a consulta da cobrança confirma.
    console.error('Aviso da Medusa não processado', err instanceof Error ? err.message : '');
    return new Response(null, { status: 503 });
  }
}
