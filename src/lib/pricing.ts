/**
 * Regras de precificação da plataforma (valores em centavos).
 * Pix: 7,77% + R$ 3,80 por transação. Sem retenção de saldo (liberação imediata).
 * Saque: mínimo de R$ 50,00 e taxa padrão de R$ 10,00 debitada além do valor solicitado. A equipe muda os dois no painel (a taxa também por loja).
 */
export const PIX_FEE_BPS = 777;
export const PIX_FIXED_FEE_CENTS = 380;
export const RELEASE_DAYS = 0;
export const WITHDRAWAL_MIN_CENTS = 5000;
export const WITHDRAWAL_FEE_CENTS = 1000;
