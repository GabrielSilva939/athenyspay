import { db } from '../db';
import { AppError, nowIso } from '../util';
import { audit } from './audit';
import { isMemberRole, type TeamRole } from '../permissions';
import type { MerchantRow } from '../types';

export interface MerchantAccess {
  merchant: MerchantRow;
  role: TeamRole;
}

/** Lojas a que o usuário tem acesso: a própria (como dono) e as de que é membro. */
export async function listMerchantAccess(userId: string): Promise<MerchantAccess[]> {
  // Uma única ida ao banco: lojas próprias (dono) e lojas de que é membro.
  const rows = await db().all<MerchantRow & { member_role: string }>(
    `SELECT m.*, 'owner' AS member_role, 0 AS sort_order FROM merchants m WHERE m.user_id = ?
     UNION ALL
     SELECT m.*, mm.role AS member_role, 1 AS sort_order FROM merchant_members mm
     JOIN merchants m ON m.id = mm.merchant_id WHERE mm.user_id = ?
     ORDER BY sort_order, created_at`,
    [userId, userId],
  );
  return rows
    .filter((r) => r.member_role === 'owner' || isMemberRole(r.member_role))
    .map((r) => ({
      merchant: r as MerchantRow,
      role: (r.member_role === 'owner' ? 'owner' : r.member_role) as TeamRole,
    }));
}

export interface TeamMember {
  userId: string;
  name: string;
  email: string;
  role: TeamRole;
  createdAt: string | null;
}

/** Dono e membros de uma loja. */
export async function listTeam(merchantId: string): Promise<TeamMember[]> {
  const owner = await db().first<{ id: string; name: string; email: string; created_at: string }>(
    'SELECT u.id, u.name, u.email, u.created_at FROM merchants m JOIN users u ON u.id = m.user_id WHERE m.id = ?',
    [merchantId],
  );
  const members = await db().all<{ user_id: string; name: string; email: string; role: string; created_at: string }>(
    `SELECT mm.user_id, u.name, u.email, mm.role, mm.created_at FROM merchant_members mm
     JOIN users u ON u.id = mm.user_id WHERE mm.merchant_id = ? ORDER BY mm.created_at`,
    [merchantId],
  );
  const list: TeamMember[] = [];
  if (owner) list.push({ userId: owner.id, name: owner.name, email: owner.email, role: 'owner', createdAt: owner.created_at });
  for (const m of members) {
    if (isMemberRole(m.role)) list.push({ userId: m.user_id, name: m.name, email: m.email, role: m.role, createdAt: m.created_at });
  }
  return list;
}

/** Convida uma conta existente de lojista para a equipe. A pessoa precisa ter criado conta antes. */
export async function addMember(merchantId: string, rawEmail: string, role: string, actorId: string): Promise<void> {
  const email = rawEmail.trim().toLowerCase();
  if (!isMemberRole(role)) throw new AppError('Escolha um perfil válido.', 400, 'invalid_role');
  const user = await db().first<{ id: string; role: string }>('SELECT id, role FROM users WHERE email = ?', [email]);
  if (!user) {
    throw new AppError('Não há conta com este e-mail. Peça para a pessoa criar uma conta de lojista no Athenys Pay primeiro.', 404, 'user_not_found');
  }
  if (user.role !== 'merchant') throw new AppError('Este e-mail não pode ser adicionado à equipe.', 400, 'invalid_user');
  const owner = await db().first<{ user_id: string }>('SELECT user_id FROM merchants WHERE id = ?', [merchantId]);
  if (owner?.user_id === user.id) throw new AppError('Esta pessoa já é o dono da loja.', 409, 'already_member');
  const existing = await db().first('SELECT 1 AS x FROM merchant_members WHERE merchant_id = ? AND user_id = ?', [merchantId, user.id]);
  if (existing) throw new AppError('Esta pessoa já faz parte da equipe.', 409, 'already_member');
  await db().run('INSERT INTO merchant_members (merchant_id, user_id, role, created_at) VALUES (?, ?, ?, ?)', [merchantId, user.id, role, nowIso()]);
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'team.member_added', target: user.id, details: { role } });
}

export async function changeMemberRole(merchantId: string, userId: string, role: string, actorId: string): Promise<void> {
  if (!isMemberRole(role)) throw new AppError('Escolha um perfil válido.', 400, 'invalid_role');
  const r = await db().run('UPDATE merchant_members SET role = ? WHERE merchant_id = ? AND user_id = ?', [role, merchantId, userId]);
  if (r.changes === 0) throw new AppError('Membro não encontrado.', 404, 'not_found');
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'team.member_role_changed', target: userId, details: { role } });
}

export async function removeMember(merchantId: string, userId: string, actorId: string): Promise<void> {
  const r = await db().run('DELETE FROM merchant_members WHERE merchant_id = ? AND user_id = ?', [merchantId, userId]);
  if (r.changes === 0) throw new AppError('Membro não encontrado.', 404, 'not_found');
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'team.member_removed', target: userId });
}

