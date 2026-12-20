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
}

export interface ChargeResult {
  providerChargeId: string;
  /** Pix Copia e Cola (BR Code) a mostrar ao pagador. */
  copyPaste: string;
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
  createSubaccount(input: { merchantId: string; name: string; document: string }): Promise<{ ref: string }>;
  createCharge(input: ChargeRequest): Promise<ChargeResult>;
  getCharge(txid: string): Promise<ChargeStatus>;
  payout(input: { subaccountRef: string; pixKey: string; amountCents: number; idempotencyKey: string }): Promise<{ ref: string }>;
}

/** Operação que o parceiro ainda não confirmou. Vira mensagem clara para o usuário, não erro 500. */
export class ProviderNotAvailable extends Error {
  readonly code = 'provider_unavailable';
  constructor(message: string) {
    super(message);
    this.name = 'ProviderNotAvailable';
  }
}
