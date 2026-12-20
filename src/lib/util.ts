import crypto from 'node:crypto';

export class AppError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status = 400, code = 'invalid_request') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function errorMessage(err: unknown): string {
  if (err instanceof AppError) return err.message;
  console.error(err);
  return 'Ocorreu um erro inesperado. Tente novamente.';
}

export const newId = (prefix: string) => `${prefix}_${crypto.randomBytes(12).toString('hex')}`;
export const nowIso = () => new Date().toISOString();
export const addMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
export const sha256 = (value: string) => crypto.createHash('sha256').update(value).digest('hex');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [alg, saltHex, hashHex] = stored.split('$');
  if (alg !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

export function signPayload(secret: string, timestamp: number, body: string): string {
  return crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

export function formatBRL(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

/** Aceita "10,50", "1.250,00", "10.5", "R$ 99". Retorna centavos. */
export function parseBRL(input: string): number {
  let s = input.trim().replace(/\s/g, '').replace(/^R\$/i, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new AppError('Informe um valor válido, como 10,50.');
  const [integer, fraction = ''] = s.split('.');
  const cents = Number(integer) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents)) throw new AppError('Valor inválido.');
  return cents;
}

export function assertAmountCents(cents: number): number {
  if (!Number.isInteger(cents) || cents < 100 || cents > 100_000_000) {
    throw new AppError('O valor deve estar entre R$ 1,00 e R$ 1.000.000,00.', 400, 'invalid_amount');
  }
  return cents;
}

export function isValidEmail(email: string): boolean {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/** Valida formato de CPF (11 dígitos) ou CNPJ (14 dígitos). Não consulta a Receita. */
export function isValidDocument(doc: string): boolean {
  const digits = doc.replace(/\D/g, '');
  return digits.length === 11 || digits.length === 14;
}

export function maskDocument(doc: string | null | undefined): string {
  if (!doc) return '—';
  const d = doc.replace(/\D/g, '');
  if (d.length === 11) return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`;
  if (d.length === 14) return `**.${d.slice(2, 5)}.${d.slice(5, 8)}/****-${d.slice(12)}`;
  return '***';
}

export function appUrl(): string {
  return (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
}

/** Aceita AAAA-MM-DD (fuso de Brasília) ou ISO completo. */
export function parseDateParam(raw: string, name: string, endOfDay: boolean): string {
  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(raw);
  const d = isDateOnly ? new Date(`${raw}T${endOfDay ? '23:59:59.999' : '00:00:00'}-03:00`) : new Date(raw);
  if (Number.isNaN(d.getTime())) throw new AppError(`Parâmetro ${name} inválido.`, 400, 'invalid_parameter');
  return d.toISOString();
}


/** CPF com dígitos verificadores (rejeita sequências repetidas). Recebe só dígitos. */
export function isValidCpf(d: string): boolean {
  if (!/^\d{11}$/.test(d) || /^(\d)\1{10}$/.test(d)) return false;
  for (const len of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(d[i]) * (len + 1 - i);
    const dv = ((sum * 10) % 11) % 10;
    if (dv !== Number(d[len])) return false;
  }
  return true;
}

/** CNPJ com dígitos verificadores. Recebe só dígitos. */
export function isValidCnpj(d: string): boolean {
  if (!/^\d{14}$/.test(d) || /^(\d)\1{13}$/.test(d)) return false;
  const W12 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const W13 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const dv = (len: number, w: number[]) => {
    let s = 0;
    for (let i = 0; i < len; i++) s += Number(d[i]) * w[i];
    const r = s % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(12, W12) === Number(d[12]) && dv(13, W13) === Number(d[13]);
}
