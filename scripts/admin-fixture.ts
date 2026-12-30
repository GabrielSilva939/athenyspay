import { db } from '../src/lib/db';
import { newId, nowIso } from '../src/lib/util';

/** Conta da equipe pronta para os testes (no site ela nasce pelo convite). */
export async function addAdmin(email: string, name: string, passwordHash = 'x'): Promise<string> {
  const id = newId('usr');
  await db().run('INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)', [id, email, name, passwordHash, 'admin', nowIso()]);
  await db().run('INSERT INTO admin_access (user_id, is_root, restricted, created_at) VALUES (?, 0, 0, ?)', [id, nowIso()]);
  return id;
}
