import { db } from '../db';
import { AppError, addMinutes, appUrl, hashPassword, newId, nowIso, randomToken, sha256 } from '../util';
import { dropAccess, requireRoot } from './admins';
import { audit } from './audit';
import { alertAdmins, HUB, recordEntry, where, type EntryContext } from './hub';

/** Convite do painel: o único jeito de criar o acesso da segunda pessoa. Só a conta principal gera. */
export const INVITE_HOURS = 24;
export const ADMIN_PASSWORD_MIN = 12;

/** Cria o link. Um novo derruba o anterior. */
export async function createInvite(actorId: string): Promise<string> {
  await requireRoot(actorId);
  const token = randomToken();
  await db().run("DELETE FROM admin_links WHERE kind = 'convite' AND created_by = ? AND used_at IS NULL", [actorId]);
  await db().run("INSERT INTO admin_links (id, kind, created_by, created_at, expires_at) VALUES (?, 'convite', ?, ?, ?)", [sha256(token), actorId, nowIso(), addMinutes(INVITE_HOURS * 60)]);
  await audit({ actorType: 'admin', actorId, action: 'admin.link_convite' });
  return `${appUrl()}${HUB}/convite?t=${token}`;
}

/** Quem criou o link, se ele ainda vale e a pessoa ainda tem acesso. */
export async function readInvite(token: string): Promise<{ createdBy: string } | null> {
  if (!/^[\w-]{43}$/.test(token)) return null;
  const r = await db().first<{ created_by: string }>(
    `SELECT l.created_by FROM admin_links l JOIN users u ON u.id = l.created_by AND u.role = 'admin' LEFT JOIN admin_access a ON a.user_id = u.id
      WHERE l.id = ? AND l.kind = 'convite' AND l.used_at IS NULL AND l.expires_at > ? AND COALESCE(a.restricted, 0) = 0`,
    [sha256(token), nowIso()],
  );
  return r ? { createdBy: r.created_by } : null;
}

/** Gasta o link. Dois envios ao mesmo tempo: só o primeiro leva. */
async function spendInvite(token: string): Promise<string> {
  const link = await readInvite(token);
  const spent = link && (await db().run('UPDATE admin_links SET used_at = ? WHERE id = ? AND used_at IS NULL', [nowIso(), sha256(token)]));
  if (!link || !spent?.changes) throw new AppError('Este link venceu ou já foi usado.', 400, 'link_closed');
  return link.createdBy;
}

/** A pessoa convidada cria a própria conta. Ela fica com a segunda vaga, e quem estava nela perde o acesso. */
export async function acceptInvite(token: string, input: { email: string; name: string; password: string; confirm: string }, ctx: EntryContext): Promise<{ id: string; email: string }> {
  if (!(await readInvite(token))) throw new AppError('Este link venceu ou já foi usado.', 400, 'link_closed');
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new AppError('Informe um e-mail válido.');
  if (name.length < 2 || name.length > 80) throw new AppError('Informe o seu nome (2 a 80 caracteres).');
  if (input.password.length < ADMIN_PASSWORD_MIN) throw new AppError(`A senha precisa ter pelo menos ${ADMIN_PASSWORD_MIN} caracteres.`);
  if (input.password !== input.confirm) throw new AppError('As duas senhas não são iguais.');
  const existing = await db().first<{ id: string; role: string; is_root: number }>(
    'SELECT u.id, u.role, COALESCE(a.is_root, 0) AS is_root FROM users u LEFT JOIN admin_access a ON a.user_id = u.id WHERE u.email = ?', [email]);
  // A mesma recusa nos dois casos: o convite não conta de quem é o e-mail.
  if (existing && (existing.role !== 'admin' || existing.is_root)) throw new AppError('Este e-mail já está em uso na Athenys. Use outro para o painel.', 409, 'email_taken');

  const by = await spendInvite(token);
  const now = nowIso();
  const id = existing?.id ?? newId('usr');
  const others = await db().all<{ id: string }>(
    `SELECT u.id FROM users u LEFT JOIN admin_access a ON a.user_id = u.id WHERE u.role = 'admin' AND COALESCE(a.is_root, 0) = 0 AND COALESCE(a.restricted, 0) = 0 AND u.id <> ?`, [id]);
  for (const o of others) {
    await db().run(
      `INSERT INTO admin_access (user_id, is_root, restricted, created_by, created_at, restricted_at) VALUES (?, 0, 1, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET restricted = 1, restricted_at = excluded.restricted_at`, [o.id, by, now, now]);
    await dropAccess(o.id);
  }
  if (existing) {
    // O celular da conta antiga pode não ser de quem recebeu o convite.
    await dropAccess(id);
    for (const table of ['admin_totp', 'admin_backup_codes', 'admin_push']) await db().run(`DELETE FROM ${table} WHERE user_id = ?`, [id]);
    await db().run('UPDATE users SET password_hash = ?, name = ? WHERE id = ?', [hashPassword(input.password), name, id]);
  } else {
    await db().run('INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)', [id, email, name, hashPassword(input.password), 'admin', now]);
  }
  await db().run(
    `INSERT INTO admin_access (user_id, is_root, restricted, created_by, created_at) VALUES (?, 0, 0, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET restricted = 0, restricted_at = NULL, created_by = excluded.created_by`, [id, by, now]);
  // Decisão da conta principal (30/12/2026): a segunda pessoa entra só com e-mail e senha.
  await db().run('INSERT OR IGNORE INTO admin_password_only (user_id, created_by, created_at) VALUES (?, ?, ?)', [id, by, now]);
  await audit({ actorType: 'admin', actorId: by, action: 'admin.invite_used', target: id, details: { email, replaced: others.length } });
  await recordEntry(email, id, 'ok', ctx, true);
  await alertAdmins('Convite do painel usado', `${email} criou o acesso e entrou. ${where(ctx)}`, 'entrada');
  return { id, email };
}
