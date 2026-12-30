import crypto from 'node:crypto';
import { db } from '../db';
import { AppError, hashPassword, newId, nowIso } from '../util';
import { audit } from './audit';

/** Senha gerada: 16 caracteres sem símbolos ambíguos (0/O, 1/l/I). Mostrada uma única vez. */
export function generatePassword(length = 16): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < length; i++) out += alphabet[crypto.randomInt(alphabet.length)];
  return out;
}

/** Quantas pessoas entram no painel da Athenys. */
export const MAX_ADMINS = 2;

export interface AdminRow {
  id: string;
  email: string;
  name: string;
  created_at: string;
  is_root: number;
  restricted: number;
}

export async function isRootAdmin(userId: string): Promise<boolean> {
  const row = await db().first<{ is_root: number }>(
    `SELECT a.is_root FROM admin_access a JOIN users u ON u.id = a.user_id WHERE a.user_id = ? AND u.role = 'admin'`,
    [userId],
  );
  return Boolean(row?.is_root);
}

export async function requireRoot(actorId: string): Promise<void> {
  if (!(await isRootAdmin(actorId))) throw new AppError('Somente o administrador principal gerencia a equipe.', 403, 'forbidden');
}

export async function listAdmins(): Promise<AdminRow[]> {
  return db().all<AdminRow>(
    `SELECT u.id, u.email, u.name, u.created_at, COALESCE(a.is_root, 0) AS is_root, COALESCE(a.restricted, 0) AS restricted
       FROM users u LEFT JOIN admin_access a ON a.user_id = u.id
      WHERE u.role = 'admin' ORDER BY u.created_at`,
  );
}

/** Contas que podem entrar: a principal e, por ordem de criação, as demais até o limite. */
export async function allowedAdminIds(): Promise<string[]> {
  return (await listAdmins()).filter((a) => !a.restricted).sort((a, b) => b.is_root - a.is_root).slice(0, MAX_ADMINS).map((a) => a.id);
}

async function assertFreeSeat(): Promise<void> {
  if ((await listAdmins()).filter((a) => !a.restricted).length >= MAX_ADMINS) {
    throw new AppError(`Só ${MAX_ADMINS} pessoas podem ter acesso. Exclua ou restrinja uma conta para liberar a vaga.`, 409, 'admin_limit');
  }
}

/** Derruba na hora: sessões abertas e navegadores liberados da pessoa. */
export async function dropAccess(userId: string): Promise<void> {
  for (const table of ['sessions', 'admin_sessions', 'admin_challenges']) await db().run(`DELETE FROM ${table} WHERE user_id = ?`, [userId]);
  // Um navegador que outra pessoa com acesso também já usou passa para ela, para ninguém ser trancado fora por tabela.
  const allowed = (await allowedAdminIds()).filter((id) => id !== userId);
  for (const id of allowed) {
    await db().run(
      `UPDATE admin_devices SET user_id = ? WHERE user_id = ? AND revoked_at IS NULL
          AND id IN (SELECT device FROM admin_entries WHERE user_id = ? AND result = 'ok' AND device IS NOT NULL)`, [id, userId, id]);
  }
  await db().run('UPDATE admin_devices SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', [nowIso(), userId]);
}

async function targetAdmin(targetId: string) {
  const t = await db().first<{ id: string; role: string }>('SELECT id, role FROM users WHERE id = ?', [targetId]);
  if (!t || t.role !== 'admin') throw new AppError('Conta administrativa não encontrada.', 404, 'not_found');
  return t;
}

export async function setAdminRestricted(actorId: string, targetId: string, restricted: boolean): Promise<void> {
  await requireRoot(actorId);
  if (targetId === actorId) throw new AppError('Você não pode restringir a própria conta.', 400, 'self_action');
  await targetAdmin(targetId);
  if (await isRootAdmin(targetId)) throw new AppError('A conta do administrador principal não pode ser restringida.', 400, 'root_protected');
  if (!restricted) await assertFreeSeat();
  const now = nowIso();
  await db().run(
    `INSERT INTO admin_access (user_id, is_root, restricted, created_by, created_at, restricted_at) VALUES (?, 0, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET restricted = excluded.restricted, restricted_at = excluded.restricted_at`,
    [targetId, restricted ? 1 : 0, actorId, now, restricted ? now : null],
  );
  if (restricted) await dropAccess(targetId);
  await audit({ actorType: 'admin', actorId, action: restricted ? 'admin.restricted' : 'admin.unrestricted', target: targetId });
}

export async function deleteAdmin(actorId: string, targetId: string): Promise<void> {
  await requireRoot(actorId);
  if (targetId === actorId) throw new AppError('Você não pode excluir a própria conta.', 400, 'self_action');
  await targetAdmin(targetId);
  if (await isRootAdmin(targetId)) throw new AppError('A conta do administrador principal não pode ser excluída.', 400, 'root_protected');
  await dropAccess(targetId);
  await db().run('DELETE FROM admin_links WHERE created_by = ?', [targetId]);
  for (const table of ['sessions', 'admin_sessions', 'admin_challenges', 'admin_backup_codes', 'admin_totp', 'admin_push', 'admin_devices', 'admin_password_only', 'password_resets', 'admin_access']) {
    await db().run(`DELETE FROM ${table} WHERE user_id = ?`, [targetId]);
  }
  await db().run("DELETE FROM users WHERE id = ? AND role = 'admin'", [targetId]);
  await audit({ actorType: 'admin', actorId, action: 'admin.deleted', target: targetId });
}

/** Marca uma conta como administrador principal. Uso restrito a scripts de implantação (sem tela). */
export async function bootstrapRootAdmin(email: string, name: string, password: string): Promise<string> {
  const normalized = email.trim().toLowerCase();
  const now = nowIso();
  let user = await db().first<{ id: string; role: string }>('SELECT id, role FROM users WHERE email = ?', [normalized]);
  if (!user) {
    const id = newId('usr');
    await db().run('INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)', [id, normalized, name, hashPassword(password), 'admin', now]);
    user = { id, role: 'admin' };
  }
  if (user.role !== 'admin') throw new AppError('Esta conta já é de lojista. Use outro e-mail.', 409, 'not_admin');
  await db().run(
    `INSERT INTO admin_access (user_id, is_root, restricted, created_by, created_at) VALUES (?, 1, 0, NULL, ?)
     ON CONFLICT(user_id) DO UPDATE SET is_root = 1, restricted = 0`,
    [user.id, now],
  );
  return user.id;
}
