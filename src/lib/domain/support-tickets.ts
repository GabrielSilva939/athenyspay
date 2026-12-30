import { db } from '../db';
import { AppError, newId, nowIso } from '../util';
import { SUPPORT_TOPICS } from '../support';
import { audit } from './audit';
import { notifyAdmins, notifyMerchantUsers } from './push';

/** Chamados abertos pelo painel do lojista e respondidos no painel da Athenys. */
export type TicketStatus = 'open' | 'answered' | 'closed';
export interface Ticket { id: string; merchant_id: string; topic: string; status: TicketStatus; created_at: string; updated_at: string }
export interface TicketMessage { id: string; author: 'merchant' | 'admin'; body: string; created_at: string; author_name: string | null }

const MAX_BODY = 2000;
const MAX_OPEN = 5;
const HOUR_LIMIT = 20;

export const topicTitle = (id: string): string => SUPPORT_TOPICS.find((t) => t.id === id)?.title ?? 'Outro assunto';

function cleanBody(raw: string): string {
  const body = raw.trim();
  if (body.length < 2) throw new AppError('Escreva a mensagem.');
  if (body.length > MAX_BODY) throw new AppError(`A mensagem passa de ${MAX_BODY} caracteres.`);
  return body;
}

async function addMessage(ticketId: string, author: 'merchant' | 'admin', authorId: string, body: string, status: TicketStatus): Promise<void> {
  const now = nowIso();
  await db().run('INSERT INTO support_messages (id, ticket_id, author, author_id, body, created_at) VALUES (?, ?, ?, ?, ?, ?)', [newId('msg'), ticketId, author, authorId, body, now]);
  await db().run('UPDATE support_tickets SET status = ?, updated_at = ? WHERE id = ?', [status, now, ticketId]);
}

async function assertPace(merchantId: string): Promise<void> {
  const r = await db().first<{ n: number }>(
    `SELECT COUNT(*) AS n FROM support_messages m JOIN support_tickets t ON t.id = m.ticket_id WHERE t.merchant_id = ? AND m.author = 'merchant' AND m.created_at > ?`,
    [merchantId, new Date(Date.now() - 3_600_000).toISOString()],
  );
  if (Number(r?.n ?? 0) >= HOUR_LIMIT) throw new AppError('Você enviou muitas mensagens. Tente de novo daqui a pouco.', 429, 'rate_limited');
}

const tellAdmins = (merchantName: string, ticketId: string, body: string) =>
  notifyAdmins({ title: `Suporte · ${merchantName}`, body: body.slice(0, 120), url: `/login/hub/suporte?id=${ticketId}`, tag: `suporte:${ticketId}` });

export async function openTicket(merchant: { id: string; brand_name: string }, userId: string, topic: string, raw: string): Promise<string> {
  const body = cleanBody(raw);
  if (!SUPPORT_TOPICS.some((t) => t.id === topic)) throw new AppError('Escolha o assunto.');
  await assertPace(merchant.id);
  const open = await db().first<{ n: number }>(`SELECT COUNT(*) AS n FROM support_tickets WHERE merchant_id = ? AND status <> 'closed'`, [merchant.id]);
  if (Number(open?.n ?? 0) >= MAX_OPEN) throw new AppError('Você já tem conversas abertas. Continue em uma delas.', 409, 'too_many_open');
  const id = newId('sup');
  const now = nowIso();
  await db().run(`INSERT INTO support_tickets (id, merchant_id, topic, status, created_at, updated_at) VALUES (?, ?, ?, 'open', ?, ?)`, [id, merchant.id, topic, now, now]);
  await addMessage(id, 'merchant', userId, body, 'open');
  await tellAdmins(merchant.brand_name, id, body);
  return id;
}

export async function merchantReply(merchant: { id: string; brand_name: string }, userId: string, ticketId: string, raw: string): Promise<void> {
  const body = cleanBody(raw);
  const t = await db().first<Ticket>('SELECT * FROM support_tickets WHERE id = ? AND merchant_id = ?', [ticketId, merchant.id]);
  if (!t) throw new AppError('Conversa não encontrada.', 404, 'not_found');
  await assertPace(merchant.id);
  await addMessage(ticketId, 'merchant', userId, body, 'open');
  await tellAdmins(merchant.brand_name, ticketId, body);
}

export async function adminReply(adminId: string, ticketId: string, raw: string): Promise<void> {
  const body = cleanBody(raw);
  const t = await db().first<Ticket>('SELECT * FROM support_tickets WHERE id = ?', [ticketId]);
  if (!t) throw new AppError('Conversa não encontrada.', 404, 'not_found');
  await addMessage(ticketId, 'admin', adminId, body, 'answered');
  await notifyMerchantUsers(t.merchant_id, { title: 'Suporte Athenys', body: body.slice(0, 120), url: `/dashboard/suporte?conversa=${ticketId}`, tag: `suporte:${ticketId}` });
}

export async function setTicketClosed(adminId: string, ticketId: string, closed: boolean): Promise<void> {
  const r = await db().run('UPDATE support_tickets SET status = ?, updated_at = ? WHERE id = ?', [closed ? 'closed' : 'open', nowIso(), ticketId]);
  if (!r.changes) throw new AppError('Conversa não encontrada.', 404, 'not_found');
  await audit({ actorType: 'admin', actorId: adminId, action: closed ? 'support.closed' : 'support.reopened', target: ticketId });
}

const LAST = '(SELECT body FROM support_messages x WHERE x.ticket_id = t.id ORDER BY x.created_at DESC LIMIT 1) AS last_body';

export async function merchantTickets(merchantId: string): Promise<(Ticket & { last_body: string })[]> {
  return db().all(`SELECT t.*, ${LAST} FROM support_tickets t WHERE t.merchant_id = ? ORDER BY t.updated_at DESC LIMIT 30`, [merchantId]);
}

export type AdminTicket = Ticket & { last_body: string; brand_name: string };

/** Quem espera resposta aparece primeiro, do mais antigo para o mais novo. */
export async function adminTickets(filter: 'abertos' | 'resolvidos'): Promise<AdminTicket[]> {
  return db().all(
    `SELECT t.*, m.brand_name, ${LAST} FROM support_tickets t JOIN merchants m ON m.id = t.merchant_id
      WHERE t.status ${filter === 'abertos' ? '<>' : '='} 'closed'
      ORDER BY t.status = 'open' DESC, CASE WHEN t.status = 'open' THEN t.updated_at END, t.updated_at DESC LIMIT 100`,
  );
}

/** `merchantId` limita a leitura à conta do lojista. */
export async function readTicket(id: string, merchantId?: string): Promise<{ ticket: Ticket; messages: TicketMessage[] } | null> {
  const ticket = await db().first<Ticket>(`SELECT * FROM support_tickets WHERE id = ?${merchantId ? ' AND merchant_id = ?' : ''}`, merchantId ? [id, merchantId] : [id]);
  if (!ticket) return null;
  const messages = await db().all<TicketMessage>(
    `SELECT x.id, x.author, x.body, x.created_at, u.name AS author_name FROM support_messages x LEFT JOIN users u ON u.id = x.author_id WHERE x.ticket_id = ? ORDER BY x.created_at LIMIT 200`,
    [id],
  );
  return { ticket, messages };
}
