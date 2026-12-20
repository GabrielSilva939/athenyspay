import { db } from '../db';
import { sendEmail, escapeHtml } from '../email';
import { AppError, appUrl, hashPassword, nowIso, randomToken, sha256 } from '../util';
import { audit } from './audit';
import { MIN_PASSWORD_LENGTH } from './account';

export const RESET_MINUTES = 30;
const MAX_PER_HOUR = 3;

/**
 * Pede um link de nova senha. A resposta é sempre a mesma, exista a conta ou não,
 * para que ninguém descubra quais e-mails têm conta.
 * `send` existe para os testes; em produção é o envio real por e-mail.
 */
export async function requestPasswordReset(
  rawEmail: string,
  send: typeof sendEmail = sendEmail,
): Promise<{ sent: boolean; reason?: string }> {
  const email = rawEmail.trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new AppError('Informe um e-mail válido.');
  const user = await db().first<{ id: string; name: string; role: string }>('SELECT id, name, role FROM users WHERE email = ?', [email]);
  if (!user) return { sent: false, reason: 'no_account' };

  const since = new Date(Date.now() - 3_600_000).toISOString();
  const recent = await db().first<{ c: number }>('SELECT COUNT(*) AS c FROM password_resets WHERE user_id = ? AND created_at > ?', [user.id, since]);
  if ((recent?.c ?? 0) >= MAX_PER_HOUR) return { sent: false, reason: 'rate_limited' };

  const token = randomToken();
  const expires = new Date(Date.now() + RESET_MINUTES * 60_000).toISOString();
  await db().run('INSERT INTO password_resets (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)', [sha256(token), user.id, nowIso(), expires]);

  const base = user.role === 'admin' && process.env.ADMIN_HOST ? `https://${process.env.ADMIN_HOST}` : appUrl();
  const link = `${base}/redefinir-senha?t=${encodeURIComponent(token)}`;
  const first = escapeHtml(user.name.split(' ')[0] || 'olá');
  const result = await send({
    to: email,
    subject: 'Athenys Pay · Crie uma nova senha',
    text: `Olá, ${user.name.split(' ')[0]}.\n\nPara criar uma nova senha, abra o link abaixo. Ele vale por ${RESET_MINUTES} minutos e só pode ser usado uma vez.\n\n${link}\n\nSe não foi você que pediu, ignore este e-mail. Sua senha atual continua valendo.`,
    html: `<div style="font-family:Inter,Arial,sans-serif;background:#0A0A0B;color:#EFE9DD;padding:32px"><div style="max-width:480px;margin:auto"><p style="font-family:Georgia,serif;letter-spacing:.24em;color:#D9A84E;font-size:14px">ATHENYS PAY</p><h1 style="font-family:Georgia,serif;font-size:22px;color:#EFE9DD">Crie uma nova senha</h1><p style="color:#a59f93">Olá, ${first}. Para criar uma nova senha, use o botão abaixo. O link vale por ${RESET_MINUTES} minutos e só pode ser usado uma vez.</p><p style="margin:28px 0"><a href="${escapeHtml(link)}" style="background:#D9A84E;color:#0A0A0B;padding:14px 26px;border-radius:999px;text-decoration:none;font-weight:600">Criar nova senha</a></p><p style="color:#7d776c;font-size:13px">Se não foi você que pediu, ignore este e-mail. Sua senha atual continua valendo.</p></div></div>`,
  });
  await audit({ actorType: user.role === 'admin' ? 'admin' : 'merchant', actorId: user.id, action: 'account.password_reset_requested', target: user.id, details: { delivered: result.ok } });
  return result.ok ? { sent: true } : { sent: false, reason: result.error };
}

/** Confere se o link ainda vale (para mostrar o formulário ou o aviso de link vencido). */
export async function checkResetToken(token: string): Promise<boolean> {
  if (!token) return false;
  const row = await db().first<{ expires_at: string; used_at: string | null }>('SELECT expires_at, used_at FROM password_resets WHERE id = ?', [sha256(token)]);
  return Boolean(row && !row.used_at && row.expires_at > nowIso());
}

/** Troca a senha pelo link. Encerra as sessões abertas da conta. Devolve o papel da conta. */
export async function resetPassword(token: string, next: string, confirm: string): Promise<'admin' | 'merchant'> {
  const id = sha256(token || '');
  const row = await db().first<{ user_id: string; expires_at: string; used_at: string | null }>('SELECT user_id, expires_at, used_at FROM password_resets WHERE id = ?', [id]);
  if (!row || row.used_at || row.expires_at <= nowIso()) throw new AppError('Este link venceu ou já foi usado. Peça um novo.', 400, 'reset_invalid');
  if (next.length < MIN_PASSWORD_LENGTH) throw new AppError(`A nova senha deve ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`);
  if (next !== confirm) throw new AppError('A confirmação não coincide com a nova senha.');
  const claimed = await db().run('UPDATE password_resets SET used_at = ? WHERE id = ? AND used_at IS NULL', [nowIso(), id]);
  if (!claimed.changes) throw new AppError('Este link venceu ou já foi usado. Peça um novo.', 400, 'reset_invalid');
  await db().run('UPDATE users SET password_hash = ? WHERE id = ?', [hashPassword(next), row.user_id]);
  await db().run('DELETE FROM sessions WHERE user_id = ?', [row.user_id]);
  await db().run('DELETE FROM login_attempts WHERE email = (SELECT email FROM users WHERE id = ?)', [row.user_id]);
  const user = await db().first<{ role: string }>('SELECT role FROM users WHERE id = ?', [row.user_id]);
  const role = user?.role === 'admin' ? 'admin' : 'merchant';
  await audit({ actorType: role, actorId: row.user_id, action: 'account.password_reset', target: row.user_id });
  return role;
}
