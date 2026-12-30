import { db } from '../db';
import { AppError, addMinutes, appUrl, hashPassword, newId, nowIso, randomToken, sha256 } from '../util';
import { dropAccess, requireRoot } from './admins';
import { audit } from './audit';
import { alertAdmins, HUB, recordEntry, where, type EntryContext } from './hub';

/**
 * A porta do painel. Só um navegador liberado vê a tela de entrada; para os outros o endereço não existe (404).
 * Um navegador é liberado de três jeitos: ao entrar com senha e código, pelo convite de uma pessoa nova
 * ou por um link de uso único criado dentro do painel.
 */
export const INVITE_HOURS = 24;
export const DEVICE_LINK_MINUTES = 15;
export const ADMIN_PASSWORD_MIN = 12;
export type LinkKind = 'convite' | 'aparelho';

export async function deviceAllowed(device: string | null): Promise<boolean> {
  if (!device) return false;
  return !!(await db().first('SELECT id FROM admin_devices WHERE id = ? AND revoked_at IS NULL', [device]));
}

export async function allowDevice(device: string, ctx: EntryContext, userId: string): Promise<void> {
  const now = nowIso();
  await db().run(
    `INSERT INTO admin_devices (id, user_id, user_agent, place, created_at, last_used_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET user_id = excluded.user_id, user_agent = excluded.user_agent, place = excluded.place, last_used_at = excluded.last_used_at, revoked_at = NULL`,
    [device, userId, ctx.userAgent?.slice(0, 300) ?? null, ctx.place, now, now],
  );
}

/** Alguém chegou ao endereço com um passe que não vale. Registra e avisa, no máximo uma vez por hora para cada endereço. */
export async function recordIntruder(ctx: EntryContext): Promise<void> {
  const since = addMinutes(-60);
  const seen = await db().first<{ here: number | null; total: number }>(
    `SELECT SUM(ip IS ?) AS here, COUNT(*) AS total FROM admin_entries WHERE result = 'escondido' AND created_at > ?`,
    [ctx.ip, since],
  );
  if (Number(seen?.here ?? 0) > 0 || Number(seen?.total ?? 0) >= 30) return;
  await recordEntry('Sem aparelho liberado', null, 'escondido', ctx);
  if (!Number(seen?.total ?? 0)) await alertAdmins('Tentativa de abrir o painel', `Um aparelho não liberado tentou abrir o painel e foi bloqueado. ${where(ctx)}`, 'entrada');
}

export interface DeviceRow { id: string; email: string; user_agent: string | null; place: string | null; created_at: string; last_used_at: string }

export async function listDevices(): Promise<DeviceRow[]> {
  return db().all<DeviceRow>(
    `SELECT d.id, u.email, d.user_agent, d.place, d.created_at, d.last_used_at FROM admin_devices d JOIN users u ON u.id = d.user_id
      WHERE d.revoked_at IS NULL ORDER BY d.last_used_at DESC LIMIT 40`,
  );
}

/** Tira um navegador. Ele cai na hora: a sessão só vale em navegador liberado. */
export async function revokeDevice(actorId: string, publicId: string): Promise<void> {
  const target = (await listDevices()).find((d) => d.id.slice(0, 16) === publicId);
  if (!target) throw new AppError('Este aparelho já foi retirado.', 404, 'not_found');
  await db().run('UPDATE admin_devices SET revoked_at = ? WHERE id = ?', [nowIso(), target.id]);
  await audit({ actorType: 'admin', actorId, action: 'admin.device_removed', target: target.id.slice(0, 16), details: { email: target.email } });
}

/** Cria o link. Um novo derruba o anterior do mesmo tipo. Convite é só da conta principal. */
export async function createHubLink(actorId: string, kind: LinkKind): Promise<string> {
  if (kind === 'convite') await requireRoot(actorId);
  const token = randomToken();
  await db().run('DELETE FROM admin_links WHERE kind = ? AND created_by = ? AND used_at IS NULL', [kind, actorId]);
  await db().run('INSERT INTO admin_links (id, kind, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?)', [
    sha256(token), kind, actorId, nowIso(), addMinutes(kind === 'convite' ? INVITE_HOURS * 60 : DEVICE_LINK_MINUTES),
  ]);
  await audit({ actorType: 'admin', actorId, action: `admin.link_${kind}` });
  return `${appUrl()}${HUB}/${kind}?t=${token}`;
}

/** Quem criou o link, se ele ainda vale e a pessoa ainda tem acesso. */
export async function readHubLink(token: string, kind: LinkKind): Promise<{ createdBy: string } | null> {
  if (!/^[\w-]{43}$/.test(token)) return null;
  const r = await db().first<{ created_by: string }>(
    `SELECT l.created_by FROM admin_links l JOIN users u ON u.id = l.created_by AND u.role = 'admin' LEFT JOIN admin_access a ON a.user_id = u.id
      WHERE l.id = ? AND l.kind = ? AND l.used_at IS NULL AND l.expires_at > ? AND COALESCE(a.restricted, 0) = 0`,
    [sha256(token), kind, nowIso()],
  );
  return r ? { createdBy: r.created_by } : null;
}

/** Gasta o link. Dois envios ao mesmo tempo: só o primeiro leva. */
async function spendLink(token: string, kind: LinkKind): Promise<string> {
  const link = await readHubLink(token, kind);
  const spent = link && (await db().run('UPDATE admin_links SET used_at = ? WHERE id = ? AND used_at IS NULL', [nowIso(), sha256(token)]));
  if (!link || !spent?.changes) throw new AppError('Este link venceu ou já foi usado.', 400, 'link_closed');
  return link.createdBy;
}

export async function useDeviceLink(token: string, ctx: EntryContext): Promise<void> {
  if (!ctx.device) throw new AppError('Este navegador não guarda cookies. Abra em uma janela comum.', 400, 'no_device');
  const by = await spendLink(token, 'aparelho');
  await allowDevice(ctx.device, ctx, by);
  await audit({ actorType: 'admin', actorId: by, action: 'admin.device_added', target: ctx.device.slice(0, 16) });
  await alertAdmins('Aparelho novo liberado no painel', `Um link liberou este aparelho para abrir a tela de entrada. ${where(ctx)}`, 'entrada');
}

/** A pessoa convidada cria a própria conta. Ela fica com a segunda vaga, e quem estava nela perde o acesso. */
export async function acceptInvite(token: string, input: { email: string; name: string; password: string; confirm: string }, ctx: EntryContext): Promise<{ id: string; email: string }> {
  const link = await readHubLink(token, 'convite');
  if (!link) throw new AppError('Este link venceu ou já foi usado.', 400, 'link_closed');
  if (!ctx.device) throw new AppError('Este navegador não guarda cookies. Abra em uma janela comum.', 400, 'no_device');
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

  const by = await spendLink(token, 'convite');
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
    // O celular e os aparelhos da conta antiga podem não ser de quem recebeu o convite.
    await dropAccess(id);
    for (const table of ['admin_totp', 'admin_backup_codes', 'admin_push']) await db().run(`DELETE FROM ${table} WHERE user_id = ?`, [id]);
    await db().run('UPDATE users SET password_hash = ?, name = ? WHERE id = ?', [hashPassword(input.password), name, id]);
  } else {
    await db().run('INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)', [id, email, name, hashPassword(input.password), 'admin', now]);
  }
  await db().run(
    `INSERT INTO admin_access (user_id, is_root, restricted, created_by, created_at) VALUES (?, 0, 0, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET restricted = 0, restricted_at = NULL, created_by = excluded.created_by`, [id, by, now]);
  // Decisão da conta principal (30/12/2026): a segunda pessoa entra só com e-mail e senha, em navegador liberado.
  await db().run('INSERT OR IGNORE INTO admin_password_only (user_id, created_by, created_at) VALUES (?, ?, ?)', [id, by, now]);
  await allowDevice(ctx.device, ctx, id);
  await audit({ actorType: 'admin', actorId: by, action: 'admin.invite_used', target: id, details: { email, replaced: others.length } });
  await recordEntry(email, id, 'ok', ctx, true);
  await alertAdmins('Convite do painel usado', `${email} criou o acesso e entrou. ${where(ctx)}`, 'entrada');
  return { id, email };
}
