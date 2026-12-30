import crypto from 'node:crypto';
import { db } from '../db';
import { AppError, hashPassword, newId, nowIso, sha256 } from '../util';
import { audit } from './audit';

/**
 * Ativação da conta principal do painel por um link de uso único, para quem não tem mais o acesso antigo.
 * Aqui fica só o SHA-256 de um token aleatório de 256 bits: dá para conferir o link, não dá para descobri-lo.
 * O link vence em `until` e deixa de valer no primeiro uso.
 */
export const OWNER_SETUP = { hash: '504fcb7336526ff3083e445a15459409418518240baa5203ff61fb81b8c40c61', until: '2026-12-31T15:00:00.000Z' };
export const OWNER_PASSWORD_MIN = 12;

const usedKey = (hash: string) => `owner_setup:${hash.slice(0, 16)}`;

export async function ownerSetupOpen(token: string, setup = OWNER_SETUP): Promise<boolean> {
  if (!token || nowIso() >= setup.until) return false;
  if (!crypto.timingSafeEqual(Buffer.from(sha256(token), 'hex'), Buffer.from(setup.hash, 'hex'))) return false;
  return !(await db().first('SELECT key FROM settings WHERE key = ?', [usedKey(setup.hash)]));
}

/** Cria a conta principal com a senha escolhida na tela. As outras contas da equipe ficam restritas até ela liberar. */
export async function activateOwner(token: string, input: { email: string; name: string; password: string; confirm: string }, setup = OWNER_SETUP): Promise<string> {
  const closed = () => new AppError('Este link venceu ou já foi usado.', 400, 'setup_closed');
  if (!(await ownerSetupOpen(token, setup))) throw closed();
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new AppError('Informe um e-mail válido.');
  if (name.length < 2 || name.length > 80) throw new AppError('Informe o seu nome (2 a 80 caracteres).');
  if (input.password.length < OWNER_PASSWORD_MIN) throw new AppError(`A senha precisa ter pelo menos ${OWNER_PASSWORD_MIN} caracteres.`);
  if (input.password !== input.confirm) throw new AppError('As duas senhas não são iguais.');
  const existing = await db().first<{ id: string; role: string }>('SELECT id, role FROM users WHERE email = ?', [email]);
  if (existing && existing.role !== 'admin') throw new AppError('Este e-mail já é de uma loja. Use outro para o painel.', 409, 'not_admin');

  // Quem grava a marca primeiro fica com o link: dois envios ao mesmo tempo não criam duas contas.
  const now = nowIso();
  const claimed = await db().run('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)', [usedKey(setup.hash), now]);
  if (!claimed.changes) throw closed();
  try {
    const id = existing?.id ?? newId('usr');
    const hash = hashPassword(input.password);
    if (existing) {
      await db().run('UPDATE users SET password_hash = ?, name = ? WHERE id = ?', [hash, name, id]);
      // O celular que estava ligado à conta antiga pode não ser o do dono.
      for (const table of ['admin_totp', 'admin_backup_codes']) await db().run(`DELETE FROM ${table} WHERE user_id = ?`, [id]);
    } else {
      await db().run('INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)', [id, email, name, hash, 'admin', now]);
    }
    await db().run(
      `INSERT INTO admin_access (user_id, is_root, restricted, created_by, created_at) VALUES (?, 1, 0, NULL, ?)
       ON CONFLICT(user_id) DO UPDATE SET is_root = 1, restricted = 0, restricted_at = NULL`,
      [id, now],
    );
    await db().run(
      `INSERT INTO admin_access (user_id, is_root, restricted, created_by, created_at, restricted_at)
       SELECT id, 0, 1, ?, ?, ? FROM users WHERE role = 'admin' AND id <> ?
       ON CONFLICT(user_id) DO UPDATE SET is_root = 0, restricted = 1, restricted_at = excluded.restricted_at`,
      [id, now, now, id],
    );
    for (const table of ['admin_sessions', 'admin_challenges']) await db().run(`DELETE FROM ${table}`);
    await audit({ actorType: 'admin', actorId: id, action: 'admin.owner_set', target: id, details: { email } });
    return id;
  } catch (err) {
    await db().run('DELETE FROM settings WHERE key = ?', [usedKey(setup.hash)]);
    throw err;
  }
}
