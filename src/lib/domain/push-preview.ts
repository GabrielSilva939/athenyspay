import { db } from '../db';
import { AppError, newId } from '../util';
import { audit } from './audit';
import { countUserSubscriptions, notifyUser, pushMessages } from './push';

/** Sete avisos, com os dois valores pedidos. Cada pendente vem antes da aprovada do mesmo valor. */
const SALES: [kind: 'paymentPending' | 'paymentApproved', cents: number][] = [
  ['paymentPending', 9700], ['paymentApproved', 9700], ['paymentPending', 16700], ['paymentPending', 9700],
  ['paymentApproved', 16700], ['paymentApproved', 9700], ['paymentPending', 16700],
];
const STALE_MS = 30 * 60_000;

/**
 * Agenda avisos de venda de exemplo só para os aparelhos do dono da conta, com 1 a 2 minutos entre um e outro.
 * O texto é o mesmo da venda de verdade, por isso só a equipe manda, com código, e fica no Histórico.
 */
export async function schedulePushPreview(merchantId: string, adminId: string, now = Date.now()): Promise<number> {
  const m = await db().first<{ user_id: string }>('SELECT user_id FROM merchants WHERE id = ?', [merchantId]);
  if (!m) throw new AppError('Loja não encontrada.', 404, 'not_found');
  if (!(await countUserSubscriptions(m.user_id))) throw new AppError('Esta conta não tem aparelho com os avisos ligados. Abra o app nela e ligue em Notificações.', 409, 'no_device');
  await db().run('DELETE FROM push_previews WHERE send_at < ?', [new Date(now - STALE_MS).toISOString()]);
  if (await db().first('SELECT id FROM push_previews WHERE user_id = ?', [m.user_id])) throw new AppError('Os avisos desta conta já estão saindo. Espere terminar.', 409, 'already_running');
  let at = now;
  for (const [kind, cents] of SALES) {
    const msg = pushMessages[kind]({ id: '', amount_cents: cents, customer_name: '' });
    await db().run('INSERT INTO push_previews (id, user_id, title, body, send_at) VALUES (?, ?, ?, ?, ?)', [newId('ppv'), m.user_id, msg.title, msg.body, new Date(at).toISOString()]);
    at += 60_000 + Math.floor(Math.random() * 60_000);
  }
  await audit({ merchantId, actorType: 'admin', actorId: adminId, action: 'push.preview', target: merchantId, details: { count: SALES.length } });
  return SALES.length;
}

/** Manda o próximo aviso da hora, um por vez. Nunca lança erro: não pode atrapalhar a conferência dos Pix. */
export async function sendDuePushPreview(now = Date.now()): Promise<void> {
  try {
    const row = await db().first<{ id: string; user_id: string; title: string; body: string; send_at: string }>(
      'SELECT * FROM push_previews WHERE send_at <= ? ORDER BY send_at LIMIT 1', [new Date(now).toISOString()],
    );
    if (!row) return;
    const taken = await db().run('DELETE FROM push_previews WHERE id = ?', [row.id]);
    if (!taken.changes || Date.parse(row.send_at) < now - STALE_MS) return;
    await notifyUser(row.user_id, { title: row.title, body: row.body, url: '/dashboard/cobrancas', tag: `preview:${row.id}`, sound: 'sale' });
  } catch (err) {
    console.error('[push] falha no aviso de exemplo', err instanceof Error ? err.message : '');
  }
}
