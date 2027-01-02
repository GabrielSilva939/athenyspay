import { db } from '../db';
import { runAfterResponse } from '../background';
import { expireDuePayments, reconcileProviderPayments } from './payments';
import { refreshRouteRank } from './pix-route';
import { sendDuePushPreview } from './push-preview';
import { processOutbox } from './notifications';
import { retryDueDeliveries } from './webhooks';

const EVERY_MS = 20_000;
let lastTry = 0;

/** Só um servidor por vez: sem isso, cada um conferiria os mesmos Pix e as adquirentes limitariam as consultas. */
async function takeTurn(): Promise<boolean> {
  const now = Date.now();
  await db().run(`INSERT OR IGNORE INTO settings (key, value) VALUES ('due_work_at', '0')`);
  const r = await db().run(`UPDATE settings SET value = ? WHERE key = 'due_work_at' AND CAST(value AS INTEGER) < ?`, [String(now), now - EVERY_MS]);
  return r.changes > 0;
}

/** Confirma Pix pagos, expira os vencidos, reenvia webhooks e manda os e-mails da fila. */
export async function runDueWork(limit = 40): Promise<{ skipped: true } | { checked: number; paid: number; expired: number; failed: number }> {
  if (!(await takeTurn())) return { skipped: true };
  const result = await reconcileProviderPayments(limit);
  await expireDuePayments(20);
  await retryDueDeliveries(10);
  await processOutbox(10);
  await refreshRouteRank();
  await sendDuePushPreview();
  return result;
}

/**
 * Pendências que não podem esperar. A cada minuto quem chama é o relógio da Cloudflare (/api/cron/pagamentos);
 * o movimento do painel e dos checkouts adianta, no máximo uma vez a cada 20 segundos em toda a plataforma.
 */
export async function kickDueWork(): Promise<void> {
  if (Date.now() - lastTry < EVERY_MS) return;
  lastTry = Date.now();
  await runAfterResponse(() => runDueWork());
}
