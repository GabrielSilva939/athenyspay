import { db } from '../db';
import { AppError, newId, parseBRL } from '../util';
import { audit } from './audit';
import { countUserSubscriptions, notifyUser, pushMessages } from './push';

/** O que já vem escrito no campo: um valor por venda, separados por espaço. */
export const PREVIEW_DEFAULT = '167 167 42,38 42,38 42,38';
const MAX_SALES = 10;
/** Da pendente até a aprovada, em segundos. O máximo é o que dá para esperar dentro de uma execução do relógio. */
export const APPROVE_SECONDS = { min: 5, max: 30, start: 10 };
/** Da aprovada até a próxima venda, em minutos. O relógio passa de minuto em minuto: pode variar alguns segundos. */
export const NEXT_MINUTES = { min: 1, max: 30, start: 1 };
const STALE_MS = 30 * 60_000;

export type PreviewPlan = { sales: number[]; approveSeconds: number; nextMinutes: number };
type Row = { id: string; user_id: string; title: string; body: string; send_at: string };
const iso = (ms: number) => new Date(ms).toISOString();

/** "167 42,38" vira [16700, 4238]: cada valor é uma venda, na ordem escrita. */
export function parsePreviewSales(text: string): number[] {
  const values = text.replace(/R\$/gi, ' ').split(/[\s;]+/).filter(Boolean).map(parseBRL);
  if (!values.length || values.length > MAX_SALES) throw new AppError(`Escreva de 1 a ${MAX_SALES} valores, separados por espaço.`, 400, 'invalid_sales');
  if (values.some((v) => v < 100 || v > 1_000_000)) throw new AppError('Cada valor vai de R$ 1,00 a R$ 10.000,00.', 400, 'invalid_sales');
  return values;
}

/** Lê o formulário da equipe. */
export function parsePreviewPlan(sales: string, seconds: string, minutes: string): PreviewPlan {
  const whole = (text: string, r: { min: number; max: number }, what: string) => {
    const n = /^\d{1,3}$/.test(text.trim()) ? Number(text) : NaN;
    if (!(n >= r.min && n <= r.max)) throw new AppError(`${what} de ${r.min} a ${r.max}.`, 400, 'invalid_time');
    return n;
  };
  return {
    sales: parsePreviewSales(sales),
    approveSeconds: whole(seconds, APPROVE_SECONDS, 'Segundos até aprovar: escreva um número'),
    nextMinutes: whole(minutes, NEXT_MINUTES, 'Minutos até a próxima venda: escreva um número'),
  };
}

/**
 * Agenda avisos de venda de exemplo só para os aparelhos do dono da conta: cada valor são dois, pendente e aprovada.
 * Pedir de novo recomeça do início.
 * O texto é o mesmo da venda de verdade, por isso só a equipe manda, com código, e fica no Histórico.
 */
export async function schedulePushPreview(merchantId: string, adminId: string, plan: PreviewPlan, now = Date.now()): Promise<number> {
  const m = await db().first<{ user_id: string }>('SELECT user_id FROM merchants WHERE id = ?', [merchantId]);
  if (!m) throw new AppError('Loja não encontrada.', 404, 'not_found');
  if (!(await countUserSubscriptions(m.user_id))) throw new AppError('Esta conta não tem aparelho com os avisos ligados. Abra o app nela e ligue em Notificações.', 409, 'no_device');
  await db().run('DELETE FROM push_previews WHERE user_id = ?', [m.user_id]);
  const approveMs = plan.approveSeconds * 1000;
  // Vence um pouco antes do minuto cheio, para sair nessa passada do relógio e não na seguinte.
  const nextMs = plan.nextMinutes * 60_000 - approveMs - 5_000;
  let at = now;
  for (const cents of plan.sales) {
    const sale = { id: '', amount_cents: cents, customer_name: '' };
    for (const [msg, wait] of [[pushMessages.paymentPending(sale), approveMs], [pushMessages.paymentApproved(sale), nextMs]] as const) {
      await db().run('INSERT INTO push_previews (id, user_id, title, body, send_at) VALUES (?, ?, ?, ?, ?)', [newId('ppv'), m.user_id, msg.title, msg.body, iso(at)]);
      at += wait;
    }
  }
  await audit({ merchantId, actorType: 'admin', actorId: adminId, action: 'push.preview', target: merchantId, details: plan });
  return plan.sales.length;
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
 * Manda a venda pendente da hora e espera aqui mesmo a hora da aprovada, porque o relógio só volta em 1 minuto.
 * Nunca lança erro: não pode atrapalhar a conferência dos Pix.
 */
export async function sendDuePushPreview(clock = Date.now, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<void> {
  try {
    const next = await sendNext(clock());
    if (next === null || next > APPROVE_SECONDS.max * 1000) return;
    await wait(next);
    await sendNext(clock());
  } catch (err) {
    console.error('[push] falha no aviso de exemplo', err instanceof Error ? err.message : '');
  }
}
