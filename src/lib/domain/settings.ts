import { db } from '../db';
import { PIX_FEE_BPS, PIX_FIXED_FEE_CENTS, WITHDRAWAL_FEE_CENTS, WITHDRAWAL_MIN_CENTS } from '../pricing';

export interface Settings {
  platformName: string;
  pixKey: string;
  pixCity: string;
  defaultFeeBps: number;
  defaultFixedFeeCents: number;
  paymentTtlMinutes: number;
  withdrawalFeeCents: number;
  withdrawalMinCents: number;
}

const DEFAULTS: Record<string, string> = {
  platform_name: 'Athenys Pay',
  pix_key: '',
  pix_city: 'BELO HORIZONTE',
  default_fee_bps: String(PIX_FEE_BPS),
  default_fixed_fee_cents: String(PIX_FIXED_FEE_CENTS),
  payment_ttl_minutes: '30',
  withdrawal_fee_cents: String(WITHDRAWAL_FEE_CENTS),
  withdrawal_min_cents: String(WITHDRAWAL_MIN_CENTS),
};

export async function getSettings(): Promise<Settings> {
  const rows = await db().all<{ key: string; value: string }>('SELECT key, value FROM settings');
  const stored = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const m = { ...DEFAULTS, ...stored };
  return {
    platformName: m.platform_name,
    pixKey: stored.pix_key || process.env.PIX_KEY || '',
    pixCity: stored.pix_city || process.env.PIX_CITY || DEFAULTS.pix_city,
    defaultFeeBps: Number(m.default_fee_bps),
    defaultFixedFeeCents: Number(m.default_fixed_fee_cents),
    paymentTtlMinutes: Number(m.payment_ttl_minutes),
    withdrawalFeeCents: Number(m.withdrawal_fee_cents),
    withdrawalMinCents: Number(m.withdrawal_min_cents),
  };
}

export async function setSetting(key: string, value: string): Promise<void> {
  await db().run(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, value],
  );
}

/**
 * Saque manual: o seller pede pelo painel e a equipe envia o Pix pela conta da adquirente e marca como pago.
 * Fica desligado até a plataforma decidir, porque nenhuma adquirente integrada envia o saque sozinha.
 */
export async function manualPayoutsOn(): Promise<boolean> {
  return (await db().first<{ value: string }>(`SELECT value FROM settings WHERE key = 'manual_payouts'`))?.value === '1';
}

/** Simulação de Pix só existe fora de produção, salvo se ativada explicitamente. */
export function simulationEnabled(): boolean {
  const flag = process.env.CHACALPAY_SIMULATION;
  if (flag === 'true') return true;
  if (flag === 'false') return false;
  return process.env.NODE_ENV !== 'production';
}
