import { db } from '../db';
import { AppError, newId } from '../util';
import { audit } from './audit';
import { countUserSubscriptions, notifyUser, pushMessages } from './push';

/** Uma venda por vez, alternando os dois valores. Cada uma são dois avisos: pendente e aprovada. */
const SALES_CENTS = [9700, 16700, 9700, 16700];
export const PREVIEW_COUNT = SALES_CENTS.length * 2;
/** Da venda pendente até a aprovada dela. */
const APPROVE_MS = 10_000;
/** Da aprovada até a próxima venda. O relógio passa de minuto em minuto, então na prática fica entre 1 e 2 minutos. */
const NEXT_SALE_MS = 60_000;
const STALE_MS = 30 * 60_000;

type Row = { id: string; user_id: string; title: string; body: string; send_at: string };
const iso = (ms: number) => new Date(ms).toISOString();

/**
 * Agenda avisos de venda de exemplo só para os aparelhos do dono da conta. Pedir de novo recomeça do início.
 * O texto é o mesmo da venda de verdade, por isso só a equipe manda, com código, e fica no Histórico.
 */
export async function schedulePushPreview(merchantId: string, adminId: string, now = Date.now()): Promise<number> {
  const m = await db().first<{ user_id: string }>('SELECT user_id FROM merchants WHERE id = ?', [merchantId]);
  if (!m) throw new AppError('Loja não encontrada.', 404, 'not_found');
  if (!(await countUserSubscriptions(m.user_id))) throw new AppError('Esta conta não tem aparelho com os avisos ligados. Abra o app nela e ligue em Notificações.', 409, 'no_device');
  await db().run('DELETE FROM push_previews WHERE user_id = ?', [m.user_id]);
  let at = now;
  for (const cents of SALES_CENTS) {
    const sale = { id: '', amount_cents: cents, customer_name: '' };
    for (const [msg, wait] of [[pushMessages.paymentPending(sale), APPROVE_MS], [pushMessages.paymentApproved(sale), NEXT_SALE_MS]] as const) {
      await db().run('INSERT INTO push_previews (id, user_id, title, body, send_at) VALUES (?, ?, ?, ?, ?)', [newId('ppv'), m.user_id, msg.title, msg.body, iso(at)]);
      at += wait;
    }
  }
  await audit({ merchantId, actorType: 'admin', actorId: adminId, action: 'push.preview', target: merchantId, details: { count: PREVIEW_COUNT } });
  return PREVIEW_COUNT;
}

/** Manda o aviso da vez. Devolve quanto falta para o seguinte da mesma conta, ou null se não há. */
async function sendNext(now: number): Promise<number | null> {
  const row = await db().first<Row>('SELECT * FROM push_previews WHERE send_at <= ? ORDER BY send_at LIMIT 1', [iso(now)]);
  if (!row) return null;
  const late = now - Date.parse(row.send_at);
  if (late > STALE_MS) {
    await db().run('DELETE FROM push_previews WHERE user_id = ?', [row.user_id]);
    return null;
  }
  // Quem apaga é quem manda: dois servidores nunca repetem o mesmo aviso.
  if (!(await db().run('DELETE FROM push_previews WHERE id = ?', [row.id])).changes) return null;
  // O relógio pode ter chegado atrasado: empurra os seguintes junto, para manter os intervalos.
  const rest = await db().all<Row>('SELECT * FROM push_previews WHERE user_id = ? ORDER BY send_at', [row.user_id]);
  for (const r of rest) await db().run('UPDATE push_previews SET send_at = ? WHERE id = ?', [iso(Date.parse(r.send_at) + late), r.id]);
  await notifyUser(row.user_id, { title: row.title, body: row.body, url: '/dashboard/cobrancas', tag: `preview:${row.id}`, sound: 'sale' });
  return rest.length ? Date.parse(rest[0].send_at) + late - now : null;
}

/**
 * Manda a venda pendente da hora e espera aqui mesmo os 10 segundos da aprovada, porque o relógio só volta em 1 minuto.
 * Nunca lança erro: não pode atrapalhar a conferência dos Pix.
 */
export async function sendDuePushPreview(clock = Date.now, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<void> {
  try {
    const next = await sendNext(clock());
    if (next === null || next > APPROVE_MS) return;
    await wait(next);
    await sendNext(clock());
  } catch (err) {
    console.error('[push] falha no aviso de exemplo', err instanceof Error ? err.message : '');
  }
}
