import { runAfterResponse } from '../background';
import { expireDuePayments, reconcileProviderPayments } from './payments';
import { retryDueDeliveries } from './webhooks';

const EVERY_MS = 30_000;
let lastRun = 0;

/**
 * Pendências que não podem esperar o cron (na Vercel ele roda uma vez por dia): confirmar Pix pagos,
 * expirar os vencidos e reenviar webhooks. Aproveita o movimento do painel e dos checkouts,
 * no máximo uma vez a cada 30 segundos por instância.
 */
export async function kickDueWork(): Promise<void> {
  if (Date.now() - lastRun < EVERY_MS) return;
  lastRun = Date.now();
  await runAfterResponse(async () => {
    await reconcileProviderPayments(10, true);
    await expireDuePayments(20);
    await retryDueDeliveries(10);
  });
}
