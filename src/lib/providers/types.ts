/**
 * Contrato entre a ChacalPay e o parceiro que processa o Pix (ex.: Efí).
 * A plataforma nunca depende de um parceiro específico: só desta interface.
 *
 * `capabilities` diz o que o parceiro já confirmou por escrito/sandbox. Enquanto uma capacidade
 * estiver `false`, a plataforma recusa a operação correspondente em vez de improvisar.
 */
export interface ProviderCapabilities {
  /** Criar subconta do lojista por API, depois da aprovação dos documentos. */
  subaccount: boolean;
  /** Dividir a cobrança Pix entre a conta da plataforma e a subconta do lojista. */
  split: boolean;
  /** Enviar Pix da subconta para a chave do titular, disparado pela plataforma. */
  payout: boolean;
}

export interface ChargeRequest {
  /** Identificador da cobrança no parceiro: 26 a 35 caracteres alfanuméricos. */
  txid: string;
  amountCents: number;
  description: string;
  expiresInSeconds: number;
  /** Subconta que recebe o valor (quando `capabilities.split` for true). */
  subaccountRef?: string | null;
  /** Quem paga. Alguns parceiros exigem e-mail e CPF ou CNPJ (`needsPayer`). */
  payer?: { name: string; email: string | null; document: string | null; phone: string | null };
}

export interface ChargeResult {
  providerChargeId: string;
  /** Pix Copia e Cola (BR Code) a mostrar ao pagador. */
  copyPaste: string;
  /** Vencimento definido pelo parceiro, quando ele informa. */
  expiresAt?: string | null;
}

export type ChargeState = 'pending' | 'paid' | 'expired' | 'cancelled';

export interface ChargeStatus {
  state: ChargeState;
  amountCents?: number;
  endToEndId?: string | null;
}

export interface PixProvider {
  readonly name: string;
  readonly capabilities: ProviderCapabilities;
  /** O parceiro só gera o Pix com e-mail e CPF ou CNPJ do comprador: o checkout passa a pedir os dois. */
  readonly needsPayer?: boolean;
  /** Também exige o celular do comprador, com DDD. */
  readonly needsPhone?: boolean;
  /** Roda quando a equipe liga a adquirente: confere a conta e cadastra o aviso de pagamento. O erro aparece para a equipe. */
  prepare?(contactEmail: string): Promise<void>;
  createSubaccount(input: { merchantId: string; name: string; document: string }): Promise<{ ref: string }>;
  createCharge(input: ChargeRequest): Promise<ChargeResult>;
  /** `fresh`: ignora uma resposta guardada há pouco (usado quando o parceiro avisa que algo mudou). */
  getCharge(txid: string, fresh?: boolean): Promise<ChargeStatus>;
  payout(input: { subaccountRef: string; pixKey: string; amountCents: number; idempotencyKey: string }): Promise<{ ref: string }>;
}

/**
 * Cobrança sem split, por decisão explícita do dono da plataforma (PIX_ALLOW_WITHOUT_SPLIT na Vercel).
 * Com ela ligada, o valor inteiro entra na conta da plataforma e o repasse ao lojista sai pelo saldo/saque.
 * Vale qualquer valor preenchido, exceto "false", "0" e "nao"/"não".
 */
export function allowWithoutSplit(env: NodeJS.ProcessEnv = process.env): boolean {
  const v = (env.PIX_ALLOW_WITHOUT_SPLIT ?? '').trim().toLowerCase();
  return v !== '' && !['false', '0', 'nao', 'não', 'no'].includes(v);
}

/** Operação que o parceiro ainda não confirmou. Vira mensagem clara para o usuário, não erro 500. */
export class ProviderNotAvailable extends Error {
  readonly code = 'provider_unavailable';
  constructor(message: string) {
    super(message);
    this.name = 'ProviderNotAvailable';
  }
}
