import crypto from 'node:crypto';

/** Código de 6 dígitos que muda a cada 30 segundos (RFC 6238), o mesmo do Google Authenticator. */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_SECONDS = 30;

export function newTotpSecret(): string {
  let bits = '';
  for (const b of crypto.randomBytes(20)) bits += b.toString(2).padStart(8, '0');
  return bits.match(/.{5}/g)!.map((b) => ALPHABET[parseInt(b, 2)]).join('');
}

function decode(secret: string): Buffer {
  let bits = '';
  for (const c of secret) bits += ALPHABET.indexOf(c).toString(2).padStart(5, '0');
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
}

export const totpStep = (now = Date.now()): number => Math.floor(now / 1000 / STEP_SECONDS);

export function totpCode(secret: string, step = totpStep()): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', decode(secret)).update(counter).digest();
  const at = h[h.length - 1] & 15;
  return String((h.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** Passo em que o código vale (o atual, o anterior ou o próximo, para relógio adiantado ou atrasado). `null` se não bate. */
export function matchTotp(secret: string, code: string, now = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const given = Buffer.from(code);
  for (const step of [totpStep(now), totpStep(now) - 1, totpStep(now) + 1]) {
    if (crypto.timingSafeEqual(Buffer.from(totpCode(secret, step)), given)) return step;
  }
  return null;
}

export const totpUri = (secret: string, account: string): string =>
  `otpauth://totp/${encodeURIComponent(`Athenys Pay:${account}`)}?secret=${secret}&issuer=${encodeURIComponent('Athenys Pay')}`;
