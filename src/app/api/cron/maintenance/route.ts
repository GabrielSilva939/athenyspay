import { ok, errorResponse } from '@/lib/api';
import { AppError } from '@/lib/util';
import { expireDuePayments, reconcileProviderPayments } from '@/lib/domain/payments';
import { retryDueDeliveries } from '@/lib/domain/webhooks';
import { processOutbox } from '@/lib/domain/notifications';
import { submitAllComplete } from '@/lib/domain/profile';

export const dynamic = 'force-dynamic';

/**
 * Tarefas periódicas: expira cobranças vencidas, reenvia webhooks pendentes e envia e-mails da fila.
 * Protegido por CRON_SECRET (a Vercel envia "Authorization: Bearer <CRON_SECRET>").
 */
export async function GET(req: Request) {
  try {
    const secret = process.env.CRON_SECRET;
    if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
      throw new AppError('Não autorizado.', 401, 'unauthorized');
    }
    const expired = await expireDuePayments();
    const reconciled = await reconcileProviderPayments();
    const retried = await retryDueDeliveries();
    const emails = await processOutbox();
    const sentForReview = await submitAllComplete();
    return ok({ expired, reconciled, retried, emails, sentForReview });
  } catch (err) {
    return errorResponse(err);
  }
}
