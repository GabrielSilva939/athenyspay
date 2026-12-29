/**
 * Dados que a loja já pediu ao comprador e entrega ao checkout, para ele não digitar duas vezes.
 * Vêm num POST para /l/<link>/pedido e ficam num cookie do próprio comprador: nada disso passa pelo endereço da página.
 */
import { UF_LIST } from './uf';

export const BUYER_COOKIE = 'ath_comprador';
export const BUYER_MAX_AGE = 30 * 60;

const LIMITS = { name: 120, company: 120, email: 160, phone: 13, document: 14, zip: 8, street: 120, number: 12, complement: 60, district: 80, city: 80, state: 2 } as const;
type Key = keyof typeof LIMITS;
export type Buyer = Record<Key, string>;
/** `at` diferencia uma ida ao checkout da outra. */
export type Handoff = { at: number; buyer: Buyer };

/** Checkout da API: true quando a Athenys pede o que faltar; false quando a loja já pediu e o comprador não vê a pergunta. */
export type AskGroup = 'customer' | 'document' | 'address';
export type Ask = Record<AskGroup, boolean>;
export const ASK_ALL: Ask = { customer: true, document: true, address: true };

const KEYS = Object.keys(LIMITS) as Key[];
/** Nomes de campo aceitos, em português e em inglês, já sem acento, maiúscula ou separador. */
const NAMES: Record<Key, string[]> = {
  name: ['name', 'nome', 'nomecompleto', 'fullname'],
  company: ['company', 'empresa', 'razaosocial'],
  email: ['email'],
  phone: ['phone', 'telefone', 'celular', 'whatsapp'],
  document: ['document', 'documento', 'cpf', 'cnpj', 'cpfcnpj'],
  zip: ['zip', 'cep', 'zipcode', 'postcode'],
  street: ['street', 'rua', 'endereco', 'logradouro', 'address'],
  number: ['number', 'numero'],
  complement: ['complement', 'complemento'],
  district: ['district', 'bairro', 'neighborhood'],
  city: ['city', 'cidade'],
  state: ['state', 'uf', 'estado'],
};
const LAST_NAME = ['lastname', 'sobrenome'];

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

function clean(key: Key, raw: unknown): string {
  let v = String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (key === 'phone' || key === 'document' || key === 'zip') v = v.replace(/\D/g, '');
  if (key === 'phone' && v.length > 11 && v.startsWith('55')) v = v.slice(2);
  if (key === 'state') v = v.toUpperCase();
  // Número cortado viraria outro número: nesse caso o comprador digita.
  if ((key === 'phone' && v.length > 11) || ((key === 'document' || key === 'zip') && v.length > LIMITS[key])) return '';
  if (key === 'document' && v.length !== 11 && v.length !== 14) return '';
  if (key === 'state' && !UF_LIST.includes(v)) return '';
  return v.slice(0, LIMITS[key]);
}

/** Lê os campos enviados pela loja. Sem nenhum dado aproveitável, devolve null. */
export function readBuyer(entries: Iterable<[string, unknown]>): Buyer | null {
  const sent = new Map<string, unknown>();
  for (const [k, v] of entries) if (typeof v === 'string' || typeof v === 'number') sent.set(plain(k), v);
  const pick = (names: string[]) => names.map((n) => sent.get(n)).find((v) => v !== undefined && String(v).trim() !== '');
  const buyer = Object.fromEntries(KEYS.map((k) => [k, clean(k, pick(NAMES[k]))])) as Buyer;
  const last = clean('name', pick(LAST_NAME));
  if (buyer.name && last && !buyer.name.toLowerCase().endsWith(last.toLowerCase())) buyer.name = `${buyer.name} ${last}`.slice(0, LIMITS.name);
  if (buyer.document.length !== 14) buyer.company = '';
  return KEYS.some((k) => buyer[k]) ? buyer : null;
}

/** O endereço do checkout sem os campos do comprador, caso a loja os tenha posto ali por engano. */
export function publicQuery(params: URLSearchParams): string {
  const personal = new Set([...KEYS.flatMap((k) => NAMES[k]), ...LAST_NAME]);
  const kept = new URLSearchParams([...params].filter(([k]) => !personal.has(plain(k))));
  return kept.size ? `?${kept}` : '';
}

/** Documento e celular na tela, só com parte dos números: o comprador reconhece, quem olha de lado não copia. */
export function hideDocument(raw: string): string {
  const d = raw.replace(/\D/g, '');
  if (d.length === 11) return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`;
  return d.length === 14 ? `**.${d.slice(2, 5)}.${d.slice(5, 8)}/****-${d.slice(12)}` : '';
}

export function hidePhone(raw: string): string {
  const d = raw.replace(/\D/g, '');
  return d.length === 10 || d.length === 11 ? `(${d.slice(0, 2)}) ${d.length === 11 ? '*****' : '****'}-${d.slice(-4)}` : '';
}

const toBase64Url = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64Url = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));

export function packHandoff(buyer: Buyer, at = Date.now()): string {
  return toBase64Url(JSON.stringify({ at, b: Object.fromEntries(KEYS.filter((k) => buyer[k]).map((k) => [k, buyer[k]])) }));
}

/** O cookie pode ter sido mexido: passa pela mesma limpeza da entrada. */
export function unpackHandoff(raw: string | undefined): Handoff | null {
  if (!raw) return null;
  try {
    const { at, b } = JSON.parse(fromBase64Url(raw)) as { at: unknown; b: unknown };
    if (typeof at !== 'number' || !b || typeof b !== 'object') return null;
    const buyer = readBuyer(Object.entries(b));
    return buyer ? { at, buyer } : null;
  } catch {
    return null;
  }
}
