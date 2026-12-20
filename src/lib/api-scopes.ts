/** Escopos das chaves de API, como na Cakto: leitura e escrita por recurso. Escrita inclui leitura. */
export const API_RESOURCES = [
  { id: 'payments', label: 'Cobranças e pedidos', read: true, write: true },
  { id: 'products', label: 'Produtos', read: true, write: false },
  { id: 'links', label: 'Links de pagamento', read: true, write: true },
  { id: 'coupons', label: 'Cupons', read: true, write: true },
  { id: 'webhooks', label: 'Webhooks', read: true, write: true },
  { id: 'balance', label: 'Saldo', read: true, write: false },
  { id: 'withdrawals', label: 'Saques (consulta / solicitar)', read: true, write: true },
] as const;

export type ApiResource = (typeof API_RESOURCES)[number]['id'];
export type ApiScope = `${ApiResource}:${'read' | 'write'}`;

export const ALL_SCOPES: ApiScope[] = API_RESOURCES.flatMap((r) => [
  ...(r.read ? [`${r.id}:read` as ApiScope] : []),
  ...(r.write ? [`${r.id}:write` as ApiScope] : []),
]);

export function cleanScopes(raw: string[]): ApiScope[] {
  const set = new Set(raw.filter((s): s is ApiScope => (ALL_SCOPES as string[]).includes(s)));
  // Escrita sem leitura não faz sentido: quem cria também precisa consultar.
  for (const s of [...set]) if (s.endsWith(':write')) set.add(s.replace(':write', ':read') as ApiScope);
  return ALL_SCOPES.filter((s) => set.has(s));
}

export function hasScope(granted: ApiScope[] | null, needed: ApiScope): boolean {
  if (granted === null) return true; // chave antiga, sem escopos: acesso total
  return granted.includes(needed);
}

export function scopeLabel(s: string): string {
  const [res, mode] = s.split(':');
  const r = API_RESOURCES.find((x) => x.id === res);
  return `${r?.label ?? res} (${mode === 'write' ? 'escrita' : 'leitura'})`;
}
