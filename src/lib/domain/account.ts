import { db } from '../db';
import { AppError, hashPassword, verifyPassword } from '../util';
import { audit } from './audit';

export const MIN_PASSWORD_LENGTH = 8;

/** Troca a senha de qualquer conta (lojista ou administrador). Exige a senha atual. */
export async function changePassword(userId: string, current: string, next: string, confirm: string): Promise<void> {
  const user = await db().first<{ password_hash: string; role: string }>('SELECT password_hash, role FROM users WHERE id = ?', [userId]);
  if (!user) throw new AppError('Conta não encontrada.', 404, 'not_found');
  if (!verifyPassword(current, user.password_hash)) throw new AppError('A senha atual está incorreta.', 401, 'invalid_credentials');
  if (next.length < MIN_PASSWORD_LENGTH) throw new AppError(`A nova senha deve ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`);
  if (next !== confirm) throw new AppError('A confirmação não coincide com a nova senha.');
  if (next === current) throw new AppError('A nova senha precisa ser diferente da atual.');
  await db().run('UPDATE users SET password_hash = ? WHERE id = ?', [hashPassword(next), userId]);
  await audit({ actorType: user.role === 'admin' ? 'admin' : 'merchant', actorId: userId, action: 'account.password_changed', target: userId });
}

/** Nome de exibição da conta ("como quero ser chamado"). */
export async function updateDisplayName(userId: string, name: string): Promise<void> {
  const clean = name.trim();
  if (clean.length < 2 || clean.length > 80) throw new AppError('Informe um nome de 2 a 80 caracteres.');
  await db().run('UPDATE users SET name = ? WHERE id = ?', [clean, userId]);
  await audit({ actorType: 'admin', actorId: userId, action: 'account.name_changed', target: userId, details: { name: clean } });
}

export async function getUserAccount(userId: string) {
  return db().first<{ id: string; email: string; name: string; role: string; created_at: string }>(
    'SELECT id, email, name, role, created_at FROM users WHERE id = ?',
    [userId],
  );
}

