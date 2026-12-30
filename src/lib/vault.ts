import crypto from 'node:crypto';
import { AppError } from './util';

/**
 * Criptografia dos dados sensíveis antes de chegarem ao banco (AES-256-GCM).
 * A chave fica só em DATA_ENCRYPTION_KEY, fora do banco e do código: quem copiar o banco não lê estes campos.
 *
 * - Gravar: `seal(valor, 'coluna')`. Ler: a camada do banco (db.ts) abre sozinha as colunas desta lista.
 * - O texto cifrado fica preso à coluna: copiado para outro campo, não abre.
 * - Sem a chave configurada, grava como antes. Colunas desta lista não podem ser usadas em WHERE nem em busca.
 * - Troca de chave: DATA_ENCRYPTION_KEY=nova,antiga. A primeira grava, todas leem.
 */
export const SEALED_FIELDS = [
  { table: 'payments', pk: ['id'], columns: ['customer_document', 'metadata'] },
  { table: 'merchants', pk: ['id'], columns: ['document', 'phone', 'withdrawal_pix_key'] },
  { table: 'merchant_profiles', pk: ['merchant_id'], columns: ['birth_date', 'mother_name', 'street', 'number', 'complement'] },
  { table: 'kyc_chunks', pk: ['file_id', 'seq'], columns: ['data'] },
  { table: 'withdrawals', pk: ['id'], columns: ['pix_key'] },
  { table: 'order_shipping', pk: ['payment_id'], columns: ['phone', 'street', 'number', 'complement'] },
  { table: 'checkout_sessions', pk: ['id'], columns: ['data'] },
  { table: 'checkout_payments', pk: ['payment_id'], columns: ['buyer'] },
  { table: 'webhook_endpoints', pk: ['id'], columns: ['secret'] },
  { table: 'webhook_deliveries', pk: ['id'], columns: ['payload'] },
  { table: 'app_integrations', pk: ['endpoint_id'], columns: ['credentials'] },
  { table: 'meta_capi', pk: ['merchant_id'], columns: ['access_token'] },
  { table: 'meta_ads_conn', pk: ['merchant_id'], columns: ['access_token'] },
  { table: 'admin_totp', pk: ['user_id'], columns: ['totp_secret'] },
] as const;

export type SealedColumn = (typeof SEALED_FIELDS)[number]['columns'][number];
/** Valor de conferência guardado em settings: prova que a chave atual abre o que já foi gravado. */
export const CHECK_COLUMN = 'encryption_check';

const COLUMNS = new Set<string>(SEALED_FIELDS.flatMap((f) => [...f.columns]));
export const SEALED_PREFIX = 'enc1:';
const FORMAT = /^enc1:([0-9a-f]{12}):([A-Za-z0-9+/]+=*)$/;
const MIN_KEY_LENGTH = 40;

type Key = { id: string; key: Buffer };
let cache: { raw: string; keys: Key[] } | null = null;

function keys(): Key[] {
  const raw = process.env.DATA_ENCRYPTION_KEY?.trim() ?? '';
  if (cache?.raw === raw) return cache.keys;
  const list = raw.split(',').map((k) => k.trim()).filter(Boolean).map((text) => {
    if (text.length < MIN_KEY_LENGTH) throw new Error(`DATA_ENCRYPTION_KEY curta demais: use ao menos ${MIN_KEY_LENGTH} caracteres aleatórios.`);
    const derive = (info: string, size: number) => Buffer.from(crypto.hkdfSync('sha256', text, 'athenyspay', info, size));
    return { id: derive('id', 6).toString('hex'), key: derive('campos-v1', 32) };
  });
  cache = { raw, keys: list };
  return list;
}

export const encryptionOn = (): boolean => keys().length > 0;

/** Cifra um valor para a coluna indicada. Nulo e vazio continuam como estão. */
export function seal<T extends string | null>(value: T, column: SealedColumn | typeof CHECK_COLUMN): T {
  if (value === null || value === '') return value;
  const [current] = keys();
  if (!current) {
    // Texto digitado por alguém não pode se passar por um valor cifrado.
    if (value.startsWith(SEALED_PREFIX)) throw new AppError('Valor inválido.');
    return value;
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', current.key, iv);
  cipher.setAAD(Buffer.from(column));
  const body = Buffer.concat([iv, cipher.update(value, 'utf8'), cipher.final(), cipher.getAuthTag()]);
  return `${SEALED_PREFIX}${current.id}:${body.toString('base64')}` as T;
}

/** Abre um valor cifrado. Texto comum (gravado antes da criptografia) volta como está. */
export function unseal(value: string, column: string): string {
  if (!value.startsWith(SEALED_PREFIX)) return value;
  const m = FORMAT.exec(value);
  const found = m && keys().find((k) => k.id === m[1]);
  if (!m || !found) throw new Error(`Não foi possível abrir ${column}: a DATA_ENCRYPTION_KEY que cifrou este dado não está configurada.`);
  const body = Buffer.from(m[2], 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', found.key, body.subarray(0, 12), { authTagLength: 16 });
  decipher.setAAD(Buffer.from(column));
  decipher.setAuthTag(body.subarray(-16));
  try {
    return Buffer.concat([decipher.update(body.subarray(12, -16)), decipher.final()]).toString('utf8');
  } catch {
    throw new Error(`Não foi possível abrir ${column}: o dado cifrado foi alterado ou é de outro campo.`);
  }
}

/** Abre as colunas protegidas de uma linha lida do banco. */
export function unsealRow<T>(row: T): T {
  if (!row || typeof row !== 'object') return row;
  const r = row as Record<string, unknown>;
  for (const column in r) {
    const value = r[column];
    if (typeof value === 'string' && value.startsWith(SEALED_PREFIX) && COLUMNS.has(column)) r[column] = unseal(value, column);
  }
  return row;
}
