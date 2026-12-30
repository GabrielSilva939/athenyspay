import crypto from 'node:crypto';
import { db } from '../db';
import { sendEmail, emailProviderStatus, escapeHtml } from '../email';
import { matchTotp, newTotpSecret } from '../totp';
import { seal } from '../vault';
import { AppError, addMinutes, appUrl, formatDateTime, hashPassword, newId, nowIso, randomToken, sha256, verifyPassword } from '../util';
import { allowedAdminIds, isRootAdmin } from './admins';
import { audit } from './audit';
import { allowDevice } from './hub-door';
import { notifyAdmins } from './push';

/**
 * Entrada do painel da Athenys (/login/hub): senha, depois o código do celular. Só as duas contas liberadas entram.
 * Toda tentativa fica registrada, e quem tem acesso recebe um aviso a cada entrada.
 */
export const HUB = '/login/hub';
export const CHALLENGE_MINUTES = 10;
export const SESSION_HOURS = 12;
export const IDLE_MINUTES = 30;
const CODE_TRIES = 3;
const WINDOW_MINUTES = 15;
const BACKUP_CODES = 8;

export interface EntryContext {
  ip: string | null;
  userAgent: string | null;
  place: string | null;
  /** Hash do cookie que identifica este navegador. */
  device: string | null;
}

export type EntryResult = 'ok' | 'senha' | 'codigo' | 'sem_acesso' | 'sessao' | 'escondido';

export interface EntryRow {
  id: string;
  email: string;
  name: string | null;
  result: EntryResult;
  ip: string | null;
  user_agent: string | null;
  place: string | null;
  new_device: number;
  created_at: string;
}

const WRONG = () => new AppError('E-mail ou senha incorretos.', 401, 'invalid_credentials');
/** Confere uma senha qualquer quando o e-mail não existe, para a resposta demorar o mesmo tempo. */
let decoy = '';

export async function recordEntry(email: string, userId: string | null, result: EntryResult, ctx: EntryContext, newDevice = false): Promise<void> {
  await db().run(
    `INSERT INTO admin_entries (id, user_id, email, result, ip, user_agent, place, device, new_device, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [newId('ent'), userId, email.slice(0, 254), result, ctx.ip, ctx.userAgent?.slice(0, 300) ?? null, ctx.place, ctx.device, newDevice ? 1 : 0, nowIso()],
  );
}

/** Trava depois de erros seguidos. O limite por lugar é menor que o geral, para um estranho não trancar o dono fora. */
async function assertNotLocked(email: string, ctx: EntryContext): Promise<{ here: number }> {
  const r = await db().first<{ here: number | null; everywhere: number | null; ip_total: number | null }>(
    `SELECT SUM(email = ? AND ip IS ?) AS here, SUM(email = ?) AS everywhere, SUM(ip IS ?) AS ip_total
       FROM admin_entries WHERE result IN ('senha', 'codigo') AND created_at > ? AND (email = ? OR ip IS ?)`,
    [email, ctx.ip, email, ctx.ip, addMinutes(-WINDOW_MINUTES), email, ctx.ip],
  );
  const here = Number(r?.here ?? 0);
  if (here >= CODE_TRIES || Number(r?.everywhere ?? 0) >= 25 || Number(r?.ip_total ?? 0) >= 20) {
    throw new AppError(`Muitas tentativas. Aguarde ${WINDOW_MINUTES} minutos e tente de novo.`, 429, 'too_many_attempts');
  }
  return { here };
}

/** Registra o erro e, quando a trava fecha em cima de uma conta de verdade, avisa quem tem acesso. */
async function failed(email: string, userId: string | null, result: 'senha' | 'codigo', ctx: EntryContext, before: number): Promise<void> {
  await recordEntry(email, userId, result, ctx);
  if (userId && before + 1 === CODE_TRIES) await alertAdmins('Tentativas de entrar no painel', `Entrada travada por ${WINDOW_MINUTES} minutos para ${email}. ${where(ctx)}`, 'entrada');
}

/** Entra só com e-mail e senha? A conta principal, nunca. */
export async function isPasswordOnly(userId: string): Promise<boolean> {
  return !!(await db().first(
    'SELECT p.user_id FROM admin_password_only p LEFT JOIN admin_access a ON a.user_id = p.user_id WHERE p.user_id = ? AND COALESCE(a.is_root, 0) = 0', [userId]));
}

/** Registra a entrada, libera o navegador e avisa a equipe. */
export async function recordArrival(email: string, userId: string, ctx: EntryContext): Promise<void> {
  const known = ctx.device && (await db().first(`SELECT id FROM admin_entries WHERE user_id = ? AND device = ? AND result = 'ok' LIMIT 1`, [userId, ctx.device]));
  await recordEntry(email, userId, 'ok', ctx, !known);
  if (ctx.device) await allowDevice(ctx.device, ctx, userId);
  await alertAdmins(known ? 'Entrada no painel' : 'Entrada no painel por um aparelho novo', `${email} entrou. ${where(ctx)}`, 'entrada');
}

/** Primeira etapa. Devolve o token que libera a tela do código, ou nenhum quando a pessoa entra só com a senha. */
export async function startHubLogin(rawEmail: string, password: string, ctx: EntryContext): Promise<{ token: string | null; userId: string }> {
  const email = rawEmail.trim().toLowerCase();
  const { here } = await assertNotLocked(email, ctx);
  const user = await db().first<{ id: string; password_hash: string; role: string }>('SELECT id, password_hash, role FROM users WHERE email = ?', [email]);
  const admin = user?.role === 'admin' ? user : null;
  const right = verifyPassword(password, admin?.password_hash ?? (decoy ||= hashPassword(randomToken())));
  if (!admin || !right) {
    await failed(email, admin?.id ?? null, 'senha', ctx, here);
    throw WRONG();
  }
  if (!(await allowedAdminIds()).includes(admin.id)) {
    await recordEntry(email, admin.id, 'sem_acesso', ctx);
    await alertAdmins('Entrada recusada no painel', `${email} acertou a senha, mas não tem acesso. ${where(ctx)}`, 'entrada');
    throw WRONG();
  }
  if (await isPasswordOnly(admin.id)) {
    await recordArrival(email, admin.id, ctx);
    return { token: null, userId: admin.id };
  }
  const token = randomToken();
  await db().run('DELETE FROM admin_challenges WHERE user_id = ? OR expires_at < ?', [admin.id, nowIso()]);
  await db().run('INSERT INTO admin_challenges (id, user_id, attempts, created_at, expires_at) VALUES (?, ?, 0, ?, ?)', [sha256(token), admin.id, nowIso(), addMinutes(CHALLENGE_MINUTES)]);
  return { token, userId: admin.id };
}

export interface Challenge { userId: string; email: string; ready: boolean }

/** Quem está na tela do código, e se já ligou o aplicativo autenticador. */
export async function readChallenge(token: string | undefined): Promise<Challenge | null> {
  if (!token) return null;
  const r = await db().first<{ user_id: string; email: string; confirmed_at: string | null }>(
    `SELECT c.user_id, u.email, t.confirmed_at FROM admin_challenges c JOIN users u ON u.id = c.user_id
       LEFT JOIN admin_totp t ON t.user_id = c.user_id WHERE c.id = ? AND c.expires_at > ? AND c.attempts < ?`,
    [sha256(token), nowIso(), CODE_TRIES],
  );
  return r ? { userId: r.user_id, email: r.email, ready: !!r.confirmed_at } : null;
}

/** Chave para cadastrar no aplicativo. Só existe enquanto o primeiro código não foi confirmado. */
export async function setupSecret(userId: string): Promise<string> {
  await db().run('INSERT OR IGNORE INTO admin_totp (user_id, totp_secret, created_at) VALUES (?, ?, ?)', [userId, seal(newTotpSecret(), 'totp_secret'), nowIso()]);
  const r = await db().first<{ totp_secret: string; confirmed_at: string | null }>('SELECT totp_secret, confirmed_at FROM admin_totp WHERE user_id = ?', [userId]);
  if (!r || r.confirmed_at) throw new AppError('O aplicativo já está ligado a esta conta.', 409, 'already_set');
  return r.totp_secret;
}

const backupHash = (userId: string, code: string) => sha256(`${userId}:${code}`);

/** Confere e gasta um código do aplicativo ou um código reserva. O mesmo código não vale duas vezes. */
async function spendCode(userId: string, raw: string): Promise<boolean> {
  const code = raw.replace(/[\s-]/g, '').toUpperCase();
  const t = await db().first<{ totp_secret: string }>('SELECT totp_secret FROM admin_totp WHERE user_id = ?', [userId]);
  if (!t) return false;
  const step = matchTotp(t.totp_secret, code);
  if (step !== null) return (await db().run('UPDATE admin_totp SET last_step = ? WHERE user_id = ? AND last_step < ?', [step, userId, step])).changes > 0;
  if (!/^[A-Z0-9]{10}$/.test(code)) return false;
  return (await db().run('UPDATE admin_backup_codes SET used_at = ? WHERE id = ? AND used_at IS NULL', [nowIso(), backupHash(userId, code)])).changes > 0;
}

export async function issueBackupCodes(userId: string): Promise<string[]> {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const codes = Array.from({ length: BACKUP_CODES }, () => Array.from({ length: 10 }, () => alphabet[crypto.randomInt(alphabet.length)]).join(''));
  await db().run('DELETE FROM admin_backup_codes WHERE user_id = ?', [userId]);
  await db().run(
    `INSERT INTO admin_backup_codes (id, user_id, created_at) VALUES ${codes.map(() => '(?, ?, ?)').join(', ')}`,
    codes.flatMap((c) => [backupHash(userId, c), userId, nowIso()]),
  );
  return codes.map((c) => `${c.slice(0, 5)}-${c.slice(5)}`);
}

/** Segunda etapa. Na primeira vez, o código certo liga o aplicativo e gera os códigos reserva. */
export async function finishHubLogin(token: string, code: string, ctx: EntryContext): Promise<{ userId: string; backupCodes: string[] | null }> {
  const c = await readChallenge(token);
  if (!c) throw new AppError('O tempo acabou. Entre com a senha de novo.', 401, 'challenge_expired');
  const { here } = await assertNotLocked(c.email, ctx);
  // A tentativa é contada antes de conferir: vários envios ao mesmo tempo não passam do limite.
  const counted = await db().run('UPDATE admin_challenges SET attempts = attempts + 1 WHERE id = ? AND attempts < ?', [sha256(token), CODE_TRIES]);
  if (!counted.changes || !(await spendCode(c.userId, code))) {
    await failed(c.email, c.userId, 'codigo', ctx, here);
    throw new AppError('Código incorreto ou já usado. Espere o próximo e tente de novo.', 401, 'invalid_code');
  }
  await db().run('DELETE FROM admin_challenges WHERE id = ?', [sha256(token)]);
  if (!(await allowedAdminIds()).includes(c.userId)) throw WRONG();
  let backupCodes: string[] | null = null;
  if (!c.ready) {
    await db().run('UPDATE admin_totp SET confirmed_at = ? WHERE user_id = ?', [nowIso(), c.userId]);
    backupCodes = await issueBackupCodes(c.userId);
    await audit({ actorType: 'admin', actorId: c.userId, action: 'admin.app_linked', target: c.userId });
  }
  await recordArrival(c.email, c.userId, ctx);
  return { userId: c.userId, backupCodes };
}

/** Pede o código (ou a senha, para quem entra sem código) de novo antes de uma ação que não pode ser feita por quem só achou o painel aberto. */
export async function confirmWithCode(userId: string, code: string): Promise<void> {
  const user = await db().first<{ email: string; password_hash: string }>('SELECT email, password_hash FROM users WHERE id = ?', [userId]);
  const ctx: EntryContext = { ip: null, userAgent: null, place: 'Confirmação dentro do painel', device: null };
  const { here } = await assertNotLocked(user?.email ?? '', ctx);
  const passwordOnly = await isPasswordOnly(userId);
  if (passwordOnly ? verifyPassword(code, user?.password_hash ?? '') : await spendCode(userId, code)) return;
  if (passwordOnly) {
    await failed(user?.email ?? '', userId, 'senha', ctx, here);
    throw new AppError('Senha incorreta.', 401, 'invalid_password');
  }
  await failed(user?.email ?? '', userId, 'codigo', ctx, here);
  throw new AppError('Código incorreto ou já usado. Espere o próximo no aplicativo e tente de novo.', 401, 'invalid_code');
}

/** Desliga o aplicativo de uma conta: ela cadastra outro na próxima entrada. A própria pessoa ou o administrador principal. */
export async function resetApp(actorId: string, targetId: string): Promise<void> {
  if (actorId !== targetId && !(await isRootAdmin(actorId))) throw new AppError('Somente o administrador principal pode fazer isso.', 403, 'forbidden');
  await db().run('DELETE FROM sessions WHERE user_id = ?', [targetId]);
  await db().run('DELETE FROM admin_sessions WHERE user_id = ?', [targetId]);
  await db().run('DELETE FROM admin_backup_codes WHERE user_id = ?', [targetId]);
  await db().run('DELETE FROM admin_totp WHERE user_id = ?', [targetId]);
  await audit({ actorType: 'admin', actorId, action: 'admin.app_reset', target: targetId });
}

/* ---------------- Sessões ---------------- */

export interface HubSession { session_id: string; user_id: string; email: string; ip: string | null; user_agent: string | null; place: string | null; created_at: string; last_seen_at: string }

export async function registerHubSession(sessionId: string, userId: string, ctx: EntryContext): Promise<void> {
  const now = nowIso();
  await db().run('DELETE FROM admin_sessions WHERE created_at < ?', [addMinutes(-SESSION_HOURS * 60)]);
  await db().run('INSERT INTO admin_sessions (session_id, user_id, ip, user_agent, place, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    sessionId, userId, ctx.ip, ctx.userAgent?.slice(0, 300) ?? null, ctx.place, now, now,
  ]);
}

export async function dropHubSession(sessionId: string): Promise<void> {
  await db().run('DELETE FROM sessions WHERE id = ?', [sessionId]);
  await db().run('DELETE FROM admin_sessions WHERE session_id = ?', [sessionId]);
}

export type HubUser = { id: string; email: string; name: string; role: 'admin'; sessionId: string };

/** A sessão vale por 12 horas, cai com 30 minutos parada e só funciona no navegador em que foi aberta. */
export async function readHubSession(sessionId: string, userAgent: string | null): Promise<HubUser | null> {
  const r = await db().first<{ id: string; email: string; name: string; user_agent: string | null; last_seen_at: string }>(
    `SELECT u.id, u.email, u.name, a.user_agent, a.last_seen_at FROM admin_sessions a
       JOIN sessions s ON s.id = a.session_id JOIN users u ON u.id = a.user_id AND u.role = 'admin'
       LEFT JOIN admin_totp t ON t.user_id = u.id AND t.confirmed_at IS NOT NULL
       LEFT JOIN admin_access x ON x.user_id = u.id
       LEFT JOIN admin_password_only p ON p.user_id = u.id AND COALESCE(x.is_root, 0) = 0
      WHERE a.session_id = ? AND s.expires_at > ? AND a.last_seen_at > ? AND COALESCE(x.restricted, 0) = 0
        AND (t.user_id IS NOT NULL OR p.user_id IS NOT NULL)`,
    [sessionId, nowIso(), addMinutes(-IDLE_MINUTES)],
  );
  if (!r) return null;
  if ((userAgent?.slice(0, 300) ?? null) !== r.user_agent) {
    await dropHubSession(sessionId);
    await recordEntry(r.email, r.id, 'sessao', { ip: null, userAgent, place: null, device: null });
    await alertAdmins('Sessão do painel encerrada', `A sessão de ${r.email} apareceu em outro navegador e foi encerrada.`, 'entrada');
    return null;
  }
  if (Date.now() - Date.parse(r.last_seen_at) > 60_000) await db().run('UPDATE admin_sessions SET last_seen_at = ? WHERE session_id = ?', [nowIso(), sessionId]);
  return { id: r.id, email: r.email, name: r.name, role: 'admin', sessionId };
}

export async function listHubSessions(): Promise<HubSession[]> {
  return db().all<HubSession>(
    `SELECT a.*, u.email FROM admin_sessions a JOIN sessions s ON s.id = a.session_id JOIN users u ON u.id = a.user_id
      WHERE s.expires_at > ? AND a.last_seen_at > ? ORDER BY a.last_seen_at DESC`,
    [nowIso(), addMinutes(-IDLE_MINUTES)],
  );
}

export async function endHubSession(actorId: string, publicId: string): Promise<void> {
  const target = (await listHubSessions()).find((s) => s.session_id.slice(0, 12) === publicId);
  if (!target) throw new AppError('Esta sessão já terminou.', 404, 'not_found');
  await dropHubSession(target.session_id);
  await audit({ actorType: 'admin', actorId, action: 'admin.session_ended', target: target.user_id });
}

export async function listEntries(limit = 60): Promise<EntryRow[]> {
  return db().all<EntryRow>(
    `SELECT e.id, e.email, u.name, e.result, e.ip, e.user_agent, e.place, e.new_device, e.created_at
       FROM admin_entries e LEFT JOIN users u ON u.id = e.user_id ORDER BY e.created_at DESC LIMIT ?`,
    [limit],
  );
}

export async function backupCodesLeft(userId: string): Promise<number> {
  return Number((await db().first<{ n: number }>('SELECT COUNT(*) AS n FROM admin_backup_codes WHERE user_id = ? AND used_at IS NULL', [userId]))?.n ?? 0);
}

/* ---------------- Avisos ---------------- */

/** "Chrome no Windows", a partir do que o navegador informa. */
export function deviceName(ua: string | null): string {
  if (!ua) return 'Aparelho não informado';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\/|FxiOS/.test(ua) ? 'Firefox' : /Chrome\/|CriOS/.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Navegador';
  const system = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  return system ? `${browser} no ${system}` : browser;
}

export const where = (ctx: EntryContext) => `${[deviceName(ctx.userAgent), ctx.place, ctx.ip && `IP ${ctx.ip}`].filter(Boolean).join(', ')}.`;

/** Aviso no aparelho e, com o envio configurado, também por e-mail. Falha no aviso não impede a entrada. */
export async function alertAdmins(title: string, body: string, tag: string): Promise<void> {
  await notifyAdmins({ title, body, url: `${HUB}/seguranca`, tag: `${tag}:${Date.now()}` });
  if (!emailProviderStatus().configured) return;
  try {
    const ids = await allowedAdminIds();
    const people = await db().all<{ email: string }>(`SELECT email FROM users WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
    const text = `${body}\n\n${formatDateTime(nowIso())}\n\nSe não foi você nem a outra pessoa com acesso, troque a senha e encerre as sessões em ${appUrl()}${HUB}/seguranca`;
    await Promise.all(people.map((p) => sendEmail({ to: p.email, subject: `Athenys Pay · ${title}`, text, html: `<p>${escapeHtml(text).replace(/\n/g, '<br>')}</p>` })));
  } catch (err) {
    console.error('[hub] falha ao avisar por e-mail', err instanceof Error ? err.message : err);
  }
}
