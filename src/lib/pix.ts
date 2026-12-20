import { AppError } from './util';

/**
 * Gerador de "Pix Copia e Cola" (BR Code / EMV QRCPS-MPM), padrão do BCB.
 * Produz payload estático com valor e TXID. Quando a integração com o adquirente
 * estiver pronta, o payload dinâmico (cobrança imediata) será gerado pelo provedor.
 */

function tlv(id: string, value: string): string {
  return id + String(value.length).padStart(2, '0') + value;
}

/** CRC16-CCITT-FALSE (poly 0x1021, init 0xFFFF), como exigido pelo BR Code. */
export function crc16(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    crc ^= input.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function sanitize(value: string, max: number, upper: boolean): string {
  const cleaned = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 .\-]/g, '')
    .trim()
    .slice(0, max);
  const out = upper ? cleaned.toUpperCase() : cleaned;
  return out || 'NAO INFORMADO';
}

export interface PixInput {
  key: string;
  merchantName: string;
  city: string;
  amountCents: number;
  txid: string;
  description?: string | null;
}

export function buildPixCode(input: PixInput): string {
  if (!input.key) {
    throw new AppError('Chave Pix da plataforma não configurada.', 500, 'pix_key_missing');
  }
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    throw new AppError('Valor Pix inválido.', 400, 'invalid_amount');
  }
  const txid = input.txid.replace(/[^A-Za-z0-9]/g, '').slice(0, 25);
  if (!txid) throw new AppError('TXID inválido.', 500, 'invalid_txid');

  const merchantAccount =
    tlv('00', 'br.gov.bcb.pix') +
    tlv('01', input.key.slice(0, 77)) +
    (input.description ? tlv('02', sanitize(input.description, 72, false)) : '');

  const payload =
    tlv('00', '01') +
    tlv('26', merchantAccount) +
    '52040000' +
    '5303986' +
    tlv('54', (input.amountCents / 100).toFixed(2)) +
    '5802BR' +
    tlv('59', sanitize(input.merchantName, 25, true)) +
    tlv('60', sanitize(input.city, 15, true)) +
    tlv('62', tlv('05', txid));

  const withCrcField = payload + '6304';
  return withCrcField + crc16(withCrcField);
}
