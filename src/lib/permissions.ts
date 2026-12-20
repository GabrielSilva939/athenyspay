/** Papéis e permissões da equipe. O dono da loja (owner) tem todas as permissões. */

export const MEMBER_ROLES = ['admin', 'finance', 'developer', 'support'] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];
export type TeamRole = 'owner' | MemberRole;

export const PERMISSIONS = [
  'payments.create',
  'payments.refund',
  'links.manage',
  'coupons.manage',
  'finance.withdraw',
  'api_keys.manage',
  'webhooks.manage',
  'settings.manage',
  'team.manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_LABELS: Record<TeamRole, string> = {
  owner: 'Dono',
  admin: 'Administrador',
  finance: 'Financeiro',
  developer: 'Desenvolvedor',
  support: 'Suporte',
};

export const ROLE_DESCRIPTIONS: Record<MemberRole, string> = {
  admin: 'Tudo, exceto gerenciar a equipe.',
  finance: 'Reembolsos e saques. Não altera chaves nem links.',
  developer: 'Chaves de API e webhooks.',
  support: 'Somente consulta. Não executa ações que movimentam dinheiro ou configurações.',
};

const ROLE_PERMISSIONS: Record<MemberRole, readonly Permission[]> = {
  admin: PERMISSIONS.filter((p) => p !== 'team.manage'),
  finance: ['payments.create', 'payments.refund', 'finance.withdraw'],
  developer: ['api_keys.manage', 'webhooks.manage'],
  support: [],
};

export function hasPermission(role: TeamRole, permission: Permission): boolean {
  if (role === 'owner') return true;
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function isMemberRole(value: unknown): value is MemberRole {
  return typeof value === 'string' && (MEMBER_ROLES as readonly string[]).includes(value);
}
