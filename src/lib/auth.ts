import 'server-only';
import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { db } from './db';
import { AppError, newId, nowIso, randomToken, sha256 } from './util';
import { audit } from './domain/audit';
import type { ApiKeyRow, MerchantRow, Role } from './types';
import { hasPermission, isMemberRole, type Permission, type TeamRole } from './permissions';
import { listMerchantAccess, type MerchantAccess } from './domain/team';
import { canOperate } from './domain/users';
import { cleanScopes, type ApiScope } from './api-scopes';
import { runAfterResponse } from './background';
import { dropHubSession, readHubSession, registerHubSession, CHALLENGE_MINUTES, HUB, SESSION_HOURS, type EntryContext, type HubUser } from './domain/hub';
import { deviceAllowed, recordIntruder } from './domain/hub-door';
import { HUB_DEVICE_COOKIE } from './surface';

export const SESSION_COOKIE = 'cp_session';
const SESSION_DAYS = 7;
export const ONE_TIME_COOKIE = 'cp_once';
/** Sessão do painel administrativo: cookie separado, para que o login de lojista e o do admin não se misturem. */
export const ADMIN_COOKIE = 'cp_admin';
/** Entre a senha e o código do celular. */
const CHALLENGE_COOKIE = 'cp_admin_step';

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export async function createSession(userId: string, cookieName: string = SESSION_COOKIE): Promise<void> {
  const token = randomToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db().run('INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)', [
    sha256(token),
    userId,
    nowIso(),
    expires.toISOString(),
  ]);
  const jar = await cookies();
  jar.set(cookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    expires,
  });
}

export async function destroySession(cookieName: string = SESSION_COOKIE): Promise<void> {
  const jar = await cookies();
  const token = jar.get(cookieName)?.value;
  if (token) await db().run('DELETE FROM sessions WHERE id = ?', [sha256(token)]);
  jar.delete(cookieName);
}

/** Só contas de lojista: a equipe entra pelo painel próprio, que exige o código do celular. */
async function userFromCookie(cookieName: string): Promise<SessionUser | null> {
  const jar = await cookies();
  const token = jar.get(cookieName)?.value;
  if (!token) return null;
  const row = await db().first<SessionUser>(
    `SELECT u.id, u.email, u.name, u.role FROM sessions s
     JOIN users u ON u.id = s.user_id AND u.role = 'merchant' WHERE s.id = ? AND s.expires_at > ?`,
    [sha256(token), nowIso()],
  );
  return row ?? null;
}

export const getCurrentUser = cache((): Promise<SessionUser | null> => userFromCookie(SESSION_COOKIE));

/** Usuário da sessão do painel da Athenys (cookie próprio, com segundo fator). */
export const getAdminSession = cache(async (): Promise<HubUser | null> => {
  const [jar, head] = await Promise.all([cookies(), headers()]);
  const token = jar.get(ADMIN_COOKIE)?.value;
  if (!token) return null;
  // As duas coisas juntas: a sessão copiada para outro navegador não serve sem o passe dele.
  const [allowed, session] = await Promise.all([hubDoorOpen(), readHubSession(sha256(token), head.get('user-agent'))]);
  return allowed ? session : null;
});

/** Este navegador pode ver a tela de entrada do painel? */
const hubDoorOpen = cache(async (): Promise<boolean> => {
  const device = (await cookies()).get(HUB_DEVICE_COOKIE)?.value;
  return device ? deviceAllowed(sha256(device)) : false;
});

/** Navegador não liberado recebe a mesma página de um endereço que não existe. A tentativa fica registrada. */
export async function assertHubDoor(): Promise<void> {
  if (await hubDoorOpen()) return;
  await recordIntruder(await entryContext(false));
  notFound();
}

const strict = (maxAge: number) => ({ httpOnly: true, sameSite: 'strict' as const, secure: process.env.NODE_ENV === 'production', path: '/', maxAge });

/** Quem está pedindo para entrar: endereço, navegador e cidade aproximada (a Vercel informa a cidade). */
export async function entryContext(mark = true): Promise<EntryContext> {
  const [jar, head] = await Promise.all([cookies(), headers()]);
  let device = jar.get(HUB_DEVICE_COOKIE)?.value;
  if (!device && mark) {
    device = randomToken();
    // `lax`: abrir o painel por um atalho ou por um aviso também leva o passe.
    jar.set(HUB_DEVICE_COOKIE, device, { ...strict(400 * 86_400), sameSite: 'lax' });
  }
  let city = head.get('x-vercel-ip-city') ?? '';
  try { city = decodeURIComponent(city); } catch { /* nome fora do padrão: mostra como veio */ }
  return {
    ip: head.get('x-real-ip') ?? head.get('x-forwarded-for')?.split(',')[0].trim() ?? null,
    userAgent: head.get('user-agent'),
    place: [city, head.get('x-vercel-ip-country-region'), head.get('x-vercel-ip-country')].filter(Boolean).join(', ') || null,
    device: device ? sha256(device) : null,
  };
}

export async function setChallenge(token: string | null): Promise<void> {
  const jar = await cookies();
  if (token) jar.set(CHALLENGE_COOKIE, token, strict(CHALLENGE_MINUTES * 60));
  else jar.delete(CHALLENGE_COOKIE);
}

export const challengeToken = async (): Promise<string | undefined> => (await cookies()).get(CHALLENGE_COOKIE)?.value;

export async function createHubSession(userId: string, ctx: EntryContext): Promise<void> {
  const token = randomToken();
  await db().run('INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)', [sha256(token), userId, nowIso(), new Date(Date.now() + SESSION_HOURS * 3_600_000).toISOString()]);
  await registerHubSession(sha256(token), userId, ctx);
  (await cookies()).set(ADMIN_COOKIE, token, strict(SESSION_HOURS * 3600));
}

export async function destroyHubSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(ADMIN_COOKIE)?.value;
  if (token) await dropHubSession(sha256(token));
  jar.delete(ADMIN_COOKIE);
}

export const ACTIVE_MERCHANT_COOKIE = 'cp_merchant';

/** Loja ativa e papel do usuário, sem redirecionar (rotas de API). Mesma regra do requireMerchant. */
export async function getActiveAccess(userId: string): Promise<{ merchantId: string; role: TeamRole } | null> {
  const merchants = await listMerchantAccess(userId);
  if (merchants.length === 0) return null;
  const jar = await cookies();
  const preferred = jar.get(ACTIVE_MERCHANT_COOKIE)?.value;
  const active = merchants.find((m) => m.merchant.id === preferred) ?? merchants[0];
  return { merchantId: active.merchant.id, role: active.role };
}

/**
 * Resolve a loja ativa do usuário: a escolhida no seletor (se ele ainda pertence a ela),
 * senão a própria loja, senão a primeira em que é membro.
 */
export const requireMerchant = cache(async (): Promise<{ user: SessionUser; merchant: MerchantRow; role: TeamRole; merchants: MerchantAccess[] }> => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  // Uma só ida ao banco: sessão, usuário e lojas de acesso (antes eram duas consultas em sequência).
  // Colunas do usuário têm apelido (me_*): sem isso, "id" do usuário e "id" da loja se sobrescrevem.
  const rows = token
    ? await db().all<{ me_id: string; me_email: string; me_name: string; me_role: Role; member_role: string; sort_order: number } & MerchantRow>(
        `WITH me AS (
           SELECT u.id, u.email, u.name, u.role FROM sessions s JOIN users u ON u.id = s.user_id
           WHERE s.id = ? AND s.expires_at > ?
         )
         SELECT me.id AS me_id, me.email AS me_email, me.name AS me_name, me.role AS me_role, m.*, 'owner' AS member_role, 0 AS sort_order
           FROM me JOIN merchants m ON m.user_id = me.id
         UNION ALL
         SELECT me.id AS me_id, me.email AS me_email, me.name AS me_name, me.role AS me_role, m.*, mm.role AS member_role, 1 AS sort_order
           FROM me JOIN merchant_members mm ON mm.user_id = me.id JOIN merchants m ON m.id = mm.merchant_id
         ORDER BY sort_order, created_at`,
        [sha256(token), nowIso()],
      )
    : [];
  if (rows.length === 0) {
    // Sem loja (ou sem sessão): caminho completo, com os mesmos redirecionamentos de antes.
    const user = await getCurrentUser();
    if (!user) redirect('/login');
    redirect('/login');
  }
  const user: SessionUser = { id: rows[0].me_id, email: rows[0].me_email, name: rows[0].me_name, role: rows[0].me_role };
  if (user.role !== 'merchant') redirect('/login');
  const merchants: MerchantAccess[] = rows
    .filter((r) => r.member_role === 'owner' || isMemberRole(r.member_role))
    .map((r) => {
      const { me_id: _i, me_email: _e, me_name: _n, me_role: _r, member_role, sort_order: _s, ...merchant } = r as any;
      return { merchant: merchant as MerchantRow, role: (member_role === 'owner' ? 'owner' : member_role) as TeamRole };
    });
  if (merchants.length === 0) redirect('/login');
  const preferred = jar.get(ACTIVE_MERCHANT_COOKIE)?.value;
  const active = merchants.find((m) => m.merchant.id === preferred) ?? merchants[0];
  return { user, merchant: active.merchant, role: active.role, merchants };
});

/** Exige uma permissão da equipe para a ação. Lança erro 403 se o papel não permitir. */
export async function requirePermission(permission: Permission): Promise<{ user: SessionUser; merchant: MerchantRow; role: TeamRole; merchants: MerchantAccess[] }> {
  const ctx = await requireMerchant();
  if (!hasPermission(ctx.role, permission)) throw new AppError('Seu perfil não tem permissão para esta ação.', 403, 'forbidden');
  return ctx;
}

export const requireAdmin = cache(async (): Promise<HubUser> => {
  const user = await getAdminSession();
  if (!user) {
    await assertHubDoor();
    redirect(`${HUB}/entrar`);
  }
  return user;
});

/**
 * Guarda um segredo exibido uma única vez (chave de API, segredo de webhook) em cookie de 60s, httpOnly.
 * A página que o exibe lê e o cookie expira logo em seguida.
 */
export async function setOneTimeSecret(name: string, value: string, path: '/dashboard' | typeof HUB = '/dashboard'): Promise<void> {
  const jar = await cookies();
  jar.set(ONE_TIME_COOKIE, `${name}:${value}`, {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    path,
    maxAge: 60,
  });
}

/** Remove todas as sessões de um usuário (usado ao trocar senha ou restringir/excluir conta). */
export async function deleteUserSessions(userId: string): Promise<void> {
  await db().run('DELETE FROM sessions WHERE user_id = ?', [userId]);
}

/** Lê (sem apagar) o segredo de uso único, se ainda estiver disponível. */
export async function readOneTimeSecret(name: string): Promise<string | null> {
  const jar = await cookies();
  const raw = jar.get(ONE_TIME_COOKIE)?.value;
  if (!raw || !raw.startsWith(`${name}:`)) return null;
  return raw.slice(name.length + 1);
}

/* ---------------- Chaves de API ---------------- */

const KEY_PATTERN = /^Bearer\s+(sk_test_[A-Za-z0-9_-]{20,})$/;

export async function createApiKey(merchantId: string, label: string, actorId: string, scopes?: string[], storeId?: string) {
  const merchant = await db().first<{ status: string }>('SELECT status FROM merchants WHERE id = ?', [merchantId]);
  if (!canOperate(merchant)) {
    throw new AppError('Seu cadastro precisa estar aprovado para criar chaves de API.', 403, 'merchant_not_approved');
  }
  if (scopes && cleanScopes(scopes).length === 0) throw new AppError('Selecione pelo menos um escopo para a chave.', 400, 'invalid_scopes');
  const cleanLabel = label.trim().slice(0, 60) || 'Chave padrão';
  const secret = `sk_test_${randomToken(24)}`;
  const id = newId('key');
  await db().run(
    'INSERT INTO api_keys (id, merchant_id, label, prefix, key_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [id, merchantId, cleanLabel, secret.slice(0, 16), sha256(secret), nowIso()],
  );
  if (scopes) {
    const clean = cleanScopes(scopes);
    if (clean.length === 0) throw new AppError('Selecione pelo menos um escopo para a chave.', 400, 'invalid_scopes');
    await db().run('INSERT INTO api_key_scopes (key_id, scopes) VALUES (?, ?)', [id, JSON.stringify(clean)]);
  }
  if (storeId) await db().run('INSERT INTO checkout_store_keys (key_id, store_id) VALUES (?, ?)', [id, storeId]);
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'api_key.created', target: id });
  return secret;
}

export async function revokeApiKey(merchantId: string, keyId: string, actorId: string): Promise<void> {
  const result = await db().run(
    'UPDATE api_keys SET revoked_at = ? WHERE id = ? AND merchant_id = ? AND revoked_at IS NULL',
    [nowIso(), keyId, merchantId],
  );
  if (result.changes === 0) throw new AppError('Chave não encontrada.', 404, 'not_found');
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'api_key.revoked', target: keyId });
}

export async function listApiKeys(merchantId: string): Promise<(ApiKeyRow & { scopes: string | null })[]> {
  return db().all<ApiKeyRow & { scopes: string | null }>(
    `SELECT k.*, s.scopes FROM api_keys k LEFT JOIN api_key_scopes s ON s.key_id = k.id
     WHERE k.merchant_id = ? ORDER BY k.created_at DESC`,
    [merchantId],
  );
}

/** Autentica uma requisição da API pública pelo header Authorization: Bearer sk_test_... */
export async function authenticateApiRequest(req: Request): Promise<{ merchant: MerchantRow; keyId: string; storeId: string | null; scopes: ApiScope[] | null }> {
  const header = req.headers.get('authorization') ?? '';
  const match = KEY_PATTERN.exec(header);
  if (!match) throw new AppError('Chave de API ausente ou em formato inválido.', 401, 'unauthorized');
  // Uma consulta só: em produção cada ida ao banco é uma chamada HTTP.
  const row = await db().first<{ key_id: string; key_used_at: string | null; key_scopes: string | null; key_store: string | null } & MerchantRow>(
    `SELECT m.*, k.id AS key_id, k.last_used_at AS key_used_at, s.scopes AS key_scopes, ks.store_id AS key_store FROM api_keys k
     JOIN merchants m ON m.id = k.merchant_id
     LEFT JOIN api_key_scopes s ON s.key_id = k.id
     LEFT JOIN checkout_store_keys ks ON ks.key_id = k.id
     WHERE k.key_hash = ? AND k.revoked_at IS NULL`,
    [sha256(match[1])],
  );
  if (!row) throw new AppError('Chave de API inválida ou revogada.', 401, 'unauthorized');
  const { key_id: keyId, key_used_at: usedAt, key_scopes: scopes, key_store: storeId, ...merchant } = row;
  // "Último uso" com precisão de um minuto: loja movimentada não grava a cada pedido.
  if (!usedAt || Date.now() - Date.parse(usedAt) > 60_000) await runAfterResponse(() => db().run('UPDATE api_keys SET last_used_at = ? WHERE id = ?', [nowIso(), keyId]));
  return { merchant: merchant as MerchantRow, keyId, storeId, scopes: scopes ? (JSON.parse(scopes) as ApiScope[]) : null };
}
