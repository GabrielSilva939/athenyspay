import crypto from 'node:crypto';
import { AppError, timingSafeEqualStr } from '../util';
import { ProviderNotAvailable, allowWithoutSplit, type ChargeRequest, type ChargeResult, type ChargeStatus, type PixProvider, type ProviderCapabilities } from './types';

/**
 * Adaptador da Eleva Payments (API REST v1, Pix). Credenciais só por variáveis de ambiente, uma dupla por conta:
 *   ELEVA_API_TOKEN e ELEVA_CLIENT_ID (a original), depois ELEVA2_, ELEVA3_ e ELEVA4_.
 *
 * Só recebe Pix. Saque fica desligado: o automático exige um IP fixo do servidor, que a Vercel não tem.
 */
export interface ElevaConfig {
  token: string;
  clientId: string;
  /** Endereço público que recebe os avisos. Nulo fora de HTTPS: a confirmação vem só pela consulta. */
  webhookUrl: string | null;
}

const BASE_URL = 'https://elevapayments.live/api/v1';
/** A consulta da mesma cobrança é reaproveitada por este tempo: a página do Pix pergunta a cada poucos segundos e a Eleva pede no mínimo 30 segundos entre consultas. */
const FRESH_MS = 30_000;
const MAX_CACHED = 500;

/**
 * Cada rota é uma conta da Eleva, com chaves próprias: rota -> começo do nome das variáveis.
 * O token de cada conta também assina os avisos dela, por isso cada uma tem o seu endereço de aviso.
 */
export const ELEVA_ROUTES: Record<string, string> = { eleva: 'ELEVA', eleva2: 'ELEVA2', eleva3: 'ELEVA3', eleva4: 'ELEVA4' };

export function elevaConfigFromEnv(env: NodeJS.ProcessEnv = process.env, route = 'eleva'): ElevaConfig | null {
  const token = env[`${ELEVA_ROUTES[route]}_API_TOKEN`]?.trim();
  const clientId = env[`${ELEVA_ROUTES[route]}_CLIENT_ID`]?.trim();
  if (!token || !clientId) return null;
  const site = (env.APP_URL ?? '').trim().replace(/\/$/, '');
  return { token, clientId, webhookUrl: site.startsWith('https://') ? `${site}/api/webhooks/eleva${route === 'eleva' ? '' : `/${route}`}` : null };
}

/** Assinatura do aviso: HMAC-SHA256(token, "t.corpo"), com no máximo 5 minutos de diferença. */
export function verifyElevaSignature(token: string, header: string | null, rawBody: string, now = Date.now()): boolean {
  const m = /^t=(\d{1,12}),v1=([a-f0-9]{64})$/i.exec((header ?? '').trim());
  if (!m || Math.abs(now / 1000 - Number(m[1])) > 300) return false;
  const expected = crypto.createHmac('sha256', token).update(`${m[1]}.${rawBody}`).digest('hex');
  return timingSafeEqualStr(expected, m[2].toLowerCase());
}

type Reply = { status: number; json: any; requestId: string };
const cents = (v: unknown) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '') ? Math.round(Number(v) * 100) : undefined);
const unavailable = () => new AppError('Não foi possível gerar o Pix agora. Tente de novo em instantes.', 502, 'provider_error');

export class ElevaProvider implements PixProvider {
  readonly capabilities: ProviderCapabilities = { subaccount: false, split: false, payout: false };
  readonly needsPayer = true;
  private readonly seen = new Map<string, { at: number; status: ChargeStatus }>();
  private pausedUntil = 0;

  /** `baseUrl` só existe para testes locais. */
  constructor(private readonly cfg: ElevaConfig, private readonly baseUrl = BASE_URL, readonly name = 'eleva') {}

  private async request(method: string, path: string, body?: unknown, idempotencyKey?: string): Promise<Reply> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${this.cfg.token}`,
        'x-client-id': this.cfg.clientId,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 429) this.pausedUntil = Date.now() + Math.min(Math.max(Number(res.headers.get('retry-after')) || 10, 1), 120) * 1000;
    return { status: res.status, json: await res.json().catch(() => null), requestId: /^[\w-]{1,80}$/.exec(res.headers.get('x-request-id') ?? '')?.[0] ?? '' };
  }

  async createSubaccount(): Promise<{ ref: string }> {
    throw new ProviderNotAvailable('Criação de subconta por API ainda não está disponível na Eleva.');
  }

  async createCharge(input: ChargeRequest): Promise<ChargeResult> {
    // Sem split, o valor inteiro entra na conta da plataforma. Só com PIX_ALLOW_WITHOUT_SPLIT ligada.
    if (!allowWithoutSplit()) throw new ProviderNotAvailable('Cobrança com divisão para a subconta do lojista ainda não está disponível na Eleva.');
    const { payer } = input;
    if (!payer?.email || !payer.document) throw new AppError('Informe o e-mail e o CPF ou CNPJ do comprador.', 400, 'invalid_customer');
    const body = {
      amount: input.amountCents / 100,
      payer_name: payer.name,
      payer_email: payer.email,
      payer_cpf: payer.document,
      ...(/^(55)?\d{10,11}$/.test(payer.phone ?? '') ? { payer_phone: payer.phone } : {}),
      description: input.description.slice(0, 500),
      reference: input.txid,
      expires_in: Math.min(Math.max(Math.round(input.expiresInSeconds / 60), 5), 1440),
      ...(this.cfg.webhookUrl ? { webhook_url: this.cfg.webhookUrl } : {}),
    };
    const send = () => this.request('POST', '/payments/pix', body, input.txid);
    // Sem resposta ou com falha do lado deles, repete uma vez: a mesma Idempotency-Key nunca cria duas cobranças.
    let r = await send().catch(() => null);
    if (!r || r.status >= 500) r = await send().catch(() => null);
    const charge = r?.json?.data;
    if (!r || r.status >= 300 || !charge?.transaction_uuid || !charge.pix_code) {
      const fields = r?.json?.errors && typeof r.json.errors === 'object' ? Object.keys(r.json.errors) : [];
      console.error(`Eleva respondeu ${r?.status ?? 'sem resposta'} ao criar a cobrança`, r?.json?.error_code ?? '', fields.join(','), r?.requestId ?? '', reasonOf(r?.json, payer.name));
      if (r?.status === 422 && fields.includes('payer_cpf')) throw new AppError('CPF ou CNPJ inválido. Confira os números.', 400, 'invalid_customer');
      if (r?.status === 422 && fields.includes('payer_email')) throw new AppError('E-mail do comprador inválido.', 400, 'invalid_customer');
      throw unavailable();
    }
    if (cents(charge.amount) !== input.amountCents) {
      console.error('Eleva devolveu a cobrança com outro valor', input.txid);
      throw unavailable();
    }
    const expires = Date.parse(charge.expires_at ?? '');
    return { providerChargeId: charge.transaction_uuid, copyPaste: charge.pix_code, expiresAt: Number.isNaN(expires) ? null : new Date(expires).toISOString() };
  }

  async getCharge(id: string, fresh = false): Promise<ChargeStatus> {
    const last = this.seen.get(id);
    if (!fresh && last && Date.now() - last.at < FRESH_MS) return last.status;
    if (Date.now() < this.pausedUntil) throw new Error('Eleva: limite de consultas atingido, aguardando.');
    const { status, json } = await this.request('GET', `/payments/${encodeURIComponent(id)}`);
    const charge = json?.data?.transaction ?? json?.data ?? json?.transaction ?? json;
    if (status >= 300 || typeof charge?.status !== 'string') throw new Error(`Eleva respondeu ${status} ao consultar a cobrança`);
    const result = readStatus(charge);
    if (this.seen.size >= MAX_CACHED) this.seen.clear();
    this.seen.set(id, { at: Date.now(), status: result });
    return result;
  }

  async payout(): Promise<{ ref: string }> {
    throw new ProviderNotAvailable('Saque por Pix ainda não está disponível na Eleva.');
  }
}

/** Motivo da recusa para o registro do servidor, sem os dados do comprador que a mensagem deles pode repetir. */
export function reasonOf(json: any, payerName: string): string {
  if (typeof json?.message !== 'string') return '';
  let text = json.message.replace(/\s+/g, ' ').replace(/[^\s@]+@[^\s@]+/g, '[e-mail]').replace(/\d[\d.\-/() ]{6,}\d/g, '[número]');
  for (const word of payerName.split(/\s+/).filter((w) => w.length > 2)) text = text.replace(new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '[nome]');
  return text.slice(0, 240);
}

const WAITING = new Set(['pending', 'processing', 'refunded', 'chargeback']);

function readStatus(charge: any): ChargeStatus {
  switch (charge.status) {
    case 'completed':
      return { state: 'paid', amountCents: cents(charge.amount_gross ?? charge.amount), endToEndId: charge.end_to_end_id ?? null };
    case 'failed':
      return { state: 'cancelled' };
    case 'cancelled':
      return { state: 'expired' };
    default:
      // Estornada ou contestada não vira venda; as demais ainda podem ser pagas. Situação que não conhecemos fica no registro.
      if (!WAITING.has(charge.status)) console.error(`Eleva devolveu uma situação desconhecida: ${String(charge.status).slice(0, 40)}`);
      return { state: 'pending' };
  }
}
