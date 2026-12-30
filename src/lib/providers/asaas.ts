import crypto from 'node:crypto';
import { AppError, timingSafeEqualStr } from '../util';
import { reasonOf } from './eleva';
import { ProviderNotAvailable, allowWithoutSplit, type ChargeRequest, type ChargeResult, type ChargeStatus, type PixProvider, type ProviderCapabilities } from './types';

/**
 * Adaptador do Asaas (API v3, Pix). Credencial só por variável de ambiente: ASAAS_API_KEY.
 *
 * Cada venda vira um QR Code de uso único com prazo. Ele não exige CPF nem cadastro do comprador, e o Asaas cria a
 * cobrança dele sozinho quando o Pix chega, com o código do QR em `pixQrCodeId`. A chave Pix usada é sempre uma
 * aleatória da conta: ela aparece no Copia e Cola, e as outras mostrariam CPF, celular ou e-mail do titular.
 *
 * O aviso de pagamento é cadastrado pela própria Athenys quando a equipe liga a adquirente (`prepare`).
 * Só recebe Pix. Saque e cartão ficam para depois.
 */
export interface AsaasConfig {
  apiKey: string;
  /** Endereço público do site. Nulo fora de HTTPS: a confirmação vem só pela consulta. */
  site: string | null;
}

const BASE_URL = 'https://api.asaas.com/v3';
/** A página do Pix pergunta a cada poucos segundos, e o Asaas aceita 25 mil consultas a cada 12 horas. */
const FRESH_MS = 10_000;
const MAX_CACHED = 500;
export const ASAAS_PAID = 'PAYMENT_RECEIVED';
export const ASAAS_DISPUTES = ['PAYMENT_REFUNDED', 'PAYMENT_PARTIALLY_REFUNDED', 'PAYMENT_CHARGEBACK_REQUESTED'];

export function asaasConfigFromEnv(env: NodeJS.ProcessEnv = process.env): AsaasConfig | null {
  const apiKey = env.ASAAS_API_KEY?.trim();
  if (!apiKey) return null;
  // Na chave de testes o dinheiro é de mentira: nunca pode dar baixa em uma venda de verdade.
  if (apiKey.startsWith('$aact_hmlg_')) {
    console.error('ASAAS_API_KEY é uma chave de testes do Asaas. Use a de produção.');
    return null;
  }
  const site = (env.APP_URL ?? '').trim().replace(/\/$/, '');
  return { apiKey, site: site.startsWith('https://') ? site : null };
}

/** Senha que o Asaas devolve em cada aviso, no cabeçalho `asaas-access-token`. Sai da chave da API: não é mais um segredo para guardar. */
export const asaasWebhookToken = (apiKey: string): string => crypto.createHmac('sha256', apiKey).update('webhook').digest('hex');

export const verifyAsaasWebhook = (apiKey: string, token: string | null): boolean => timingSafeEqualStr(asaasWebhookToken(apiKey), token ?? '');

type Reply = { status: number; json: any };
/** O Asaas explica a recusa em `errors[].description`. */
const refusal = (json: any, hide: string): string => reasonOf({ message: (Array.isArray(json?.errors) ? json.errors : []).map((e: any) => `${e?.code ?? ''} ${e?.description ?? ''}`).join('; ') }, hide);
const unavailable = () => new AppError('Não foi possível gerar o Pix agora. Tente de novo em instantes.', 502, 'provider_error');

export class AsaasProvider implements PixProvider {
  readonly name = 'asaas';
  readonly capabilities: ProviderCapabilities = { subaccount: false, split: false, payout: false };
  private readonly seen = new Map<string, { at: number; status: ChargeStatus }>();
  private pausedUntil = 0;
  private pixKey: string | null = null;

  /** `baseUrl` só existe para testes locais. */
  constructor(private readonly cfg: AsaasConfig, private readonly baseUrl = BASE_URL) {}

  private async request(method: string, path: string, body?: unknown): Promise<Reply> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
      headers: { accept: 'application/json', access_token: this.cfg.apiKey, 'user-agent': 'AthenysPay', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 429) this.pausedUntil = Date.now() + Math.min(Math.max(Number(res.headers.get('ratelimit-reset')) || 10, 1), 120) * 1000;
    return { status: res.status, json: await res.json().catch(() => null) };
  }

  /** Chave Pix aleatória da conta. `null` quando ela ainda não tem uma. */
  private async randomKey(): Promise<string | null> {
    if (this.pixKey) return this.pixKey;
    const { status, json } = await this.request('GET', '/pix/addressKeys?status=ACTIVE&limit=100');
    if (status >= 300 || !Array.isArray(json?.data)) throw new Error(`Asaas respondeu ${status} ao listar as chaves Pix`);
    this.pixKey = json.data.find((k: any) => k?.type === 'EVP' && typeof k.key === 'string')?.key ?? null;
    return this.pixKey;
  }

  /** Confere a chave da API e a chave Pix, e cadastra o aviso de pagamento. Repetir não duplica nada. */
  async prepare(contactEmail: string): Promise<void> {
    let key: string | null;
    try {
      key = await this.randomKey();
    } catch (err) {
      console.error('Asaas não respondeu à conferência', err instanceof Error ? err.message : '');
      throw new AppError('O Asaas não aceitou a chave da API. Confira se ela foi copiada inteira e está ativa.', 502, 'provider_error');
    }
    if (!key) throw new AppError('Falta uma chave Pix aleatória no Asaas. Crie em Pix > Minhas chaves e tente de novo.', 400, 'provider_not_ready');
    if (!this.cfg.site) return;
    const url = `${this.cfg.site}/api/webhooks/asaas`;
    const hook = { name: 'Athenys Pay', url, sendType: 'NON_SEQUENTIALLY', enabled: true, interrupted: false, authToken: asaasWebhookToken(this.cfg.apiKey), events: [ASAAS_PAID, ...ASAAS_DISPUTES] };
    // Sem o aviso, a consulta ainda confirma o pagamento: uma falha aqui não impede de ligar.
    try {
      const list = await this.request('GET', '/webhooks?limit=100');
      if (list.status >= 300) throw new Error(`lista ${list.status}`);
      const known = list.json?.data?.find((w: any) => w?.url === url);
      const saved = known
        ? await this.request('PUT', `/webhooks/${encodeURIComponent(known.id)}`, hook)
        : await this.request('POST', '/webhooks', { ...hook, email: contactEmail, apiVersion: 3 });
      if (saved.status >= 300) throw new Error(`cadastro ${saved.status} ${refusal(saved.json, '')}`);
    } catch (err) {
      console.error('Aviso de pagamento do Asaas não cadastrado', err instanceof Error ? err.message : '');
    }
  }

  async createSubaccount(): Promise<{ ref: string }> {
    throw new ProviderNotAvailable('Subconta por API ainda não está ligada no Asaas.');
  }

  async createCharge(input: ChargeRequest): Promise<ChargeResult> {
    // Sem split, o valor inteiro entra na conta da plataforma. Só com PIX_ALLOW_WITHOUT_SPLIT ligada.
    if (!allowWithoutSplit()) throw new ProviderNotAvailable('Cobrança com divisão para a subconta do lojista não está disponível no Asaas.');
    const addressKey = await this.randomKey().catch((err) => {
      console.error(err instanceof Error ? err.message : 'Asaas sem resposta ao listar as chaves Pix');
      return null;
    });
    if (!addressKey) {
      console.error('Asaas sem chave Pix aleatória ativa: cobrança recusada', input.txid);
      throw unavailable();
    }
    const send = () =>
      this.request('POST', '/pix/qrCodes/static', {
        addressKey,
        value: input.amountCents / 100,
        format: 'PAYLOAD',
        expirationSeconds: input.expiresInSeconds,
        allowsMultiplePayments: false,
        externalReference: input.txid,
      });
    let r = await send().catch(() => null);
    // Repetir é seguro: o QR Code perdido nunca foi mostrado a ninguém.
    if (!r || r.status >= 500) r = await send().catch(() => null);
    if (!r || r.status >= 300 || !r.json?.id || !r.json.payload) {
      console.error(`Asaas respondeu ${r?.status ?? 'sem resposta'} ao criar a cobrança`, refusal(r?.json, input.payer?.name ?? ''));
      // A chave Pix pode ter sido trocada no painel do Asaas: a próxima venda procura de novo.
      this.pixKey = null;
      throw unavailable();
    }
    return { providerChargeId: String(r.json.id), copyPaste: r.json.payload };
  }

  async getCharge(id: string, fresh = false): Promise<ChargeStatus> {
    const last = this.seen.get(id);
    if (!fresh && last && Date.now() - last.at < FRESH_MS) return last.status;
    if (Date.now() < this.pausedUntil) throw new Error('Asaas: limite de consultas atingido, aguardando.');
    const { status, json } = await this.request('GET', `/payments?pixQrCodeId=${encodeURIComponent(id)}`);
    if (status >= 300 || !Array.isArray(json?.data)) throw new Error(`Asaas respondeu ${status} ao consultar a cobrança`);
    // Só vale o Pix deste QR Code e com o dinheiro já na conta. Estornado ou em análise não vira venda.
    const paid = json.data.find((p: any) => p?.pixQrCodeId === id && p.billingType === 'PIX' && p.status === 'RECEIVED');
    const result: ChargeStatus = paid ? { state: 'paid', amountCents: Math.round(Number(paid.value) * 100) } : { state: 'pending' };
    if (this.seen.size >= MAX_CACHED) this.seen.clear();
    this.seen.set(id, { at: Date.now(), status: result });
    return result;
  }

  async payout(): Promise<{ ref: string }> {
    throw new ProviderNotAvailable('Saque por Pix ainda não está disponível no Asaas.');
  }
}
