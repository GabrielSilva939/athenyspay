import crypto from 'node:crypto';
import { AppError, timingSafeEqualStr } from '../util';
import { reasonOf } from './eleva';
import { ProviderNotAvailable, allowWithoutSplit, type ChargeRequest, type ChargeResult, type ChargeStatus, type PixProvider, type ProviderCapabilities } from './types';

/**
 * Adaptador da Medusa Payments (API v1, Pix). Credencial só por variável de ambiente: MEDUSA_API_KEY.
 *
 * O endereço de aviso vai em cada cobrança (metadata.postback_url). Nesse modo a Medusa não assina o aviso, então o
 * endereço leva um código que só a Athenys sabe gerar, e o pagamento é sempre conferido na API antes da baixa.
 *
 * Só recebe Pix. Saque pela API vem desligado na conta, e o cartão tem regras próprias: os dois ficam para depois.
 */
export interface MedusaConfig {
  apiKey: string;
  /** Endereço público do site. Nulo fora de HTTPS: a confirmação vem só pela consulta. */
  site: string | null;
}

const BASE_URL = 'https://api.medusapayments.online/api/v1/api';
/** A página do Pix pergunta a cada poucos segundos: a mesma resposta serve por este tempo. */
const FRESH_MS = 10_000;
const MAX_CACHED = 500;

export function medusaConfigFromEnv(env: NodeJS.ProcessEnv = process.env): MedusaConfig | null {
  const apiKey = env.MEDUSA_API_KEY?.trim();
  if (!apiKey) return null;
  const site = (env.APP_URL ?? '').trim().replace(/\/$/, '');
  return { apiKey, site: site.startsWith('https://') ? site : null };
}

const postbackCode = (apiKey: string, txid: string): string => crypto.createHmac('sha256', apiKey).update(`postback:${txid}`).digest('hex');

export function medusaPostbackUrl(cfg: MedusaConfig, txid: string): string | null {
  return cfg.site && `${cfg.site}/api/webhooks/medusa?r=${txid}&k=${postbackCode(cfg.apiKey, txid)}`;
}

/** O aviso chegou em um endereço que nós geramos? */
export function verifyMedusaPostback(apiKey: string, params: URLSearchParams): boolean {
  const [txid, code] = [params.get('r') ?? '', params.get('k') ?? ''];
  return /^[a-zA-Z0-9]{26,35}$/.test(txid) && timingSafeEqualStr(postbackCode(apiKey, txid), code);
}

type Reply = { status: number; json: any };
const cents = (v: unknown) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '') ? Math.round(Number(v) * 100) : undefined);
const unavailable = () => new AppError('Não foi possível gerar o Pix agora. Tente de novo em instantes.', 502, 'provider_error');

export class MedusaProvider implements PixProvider {
  readonly name = 'medusa';
  readonly capabilities: ProviderCapabilities = { subaccount: false, split: false, payout: false };
  readonly needsPayer = true;
  readonly needsPhone = true;
  private readonly seen = new Map<string, { at: number; status: ChargeStatus }>();
  private pausedUntil = 0;

  /** `baseUrl` só existe para testes locais. */
  constructor(private readonly cfg: MedusaConfig, private readonly baseUrl = BASE_URL) {}

  private async request(method: string, path: string, body?: unknown): Promise<Reply> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
      headers: { accept: 'application/json', authorization: `Bearer ${this.cfg.apiKey}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 429) this.pausedUntil = Date.now() + Math.min(Math.max(Number(res.headers.get('retry-after')) || 10, 1), 120) * 1000;
    return { status: res.status, json: await res.json().catch(() => null) };
  }

  async createSubaccount(): Promise<{ ref: string }> {
    throw new ProviderNotAvailable('Criação de subconta por API não existe na Medusa.');
  }

  async createCharge(input: ChargeRequest): Promise<ChargeResult> {
    // Sem split, o valor inteiro entra na conta da plataforma. Só com PIX_ALLOW_WITHOUT_SPLIT ligada.
    if (!allowWithoutSplit()) throw new ProviderNotAvailable('Cobrança com divisão para a subconta do lojista não está disponível na Medusa.');
    const { payer } = input;
    if (!payer?.email || !payer.document) throw new AppError('Informe o e-mail e o CPF ou CNPJ do comprador.', 400, 'invalid_customer');
    if (!payer.phone) throw new AppError('Informe o celular do comprador, com DDD.', 400, 'invalid_customer');
    const postback = medusaPostbackUrl(this.cfg, input.txid);
    const body = {
      clienteNome: payer.name,
      clienteEmail: payer.email,
      clienteCpf: payer.document,
      clienteTelefone: payer.phone,
      produto: input.description.slice(0, 200),
      valor: input.amountCents / 100,
      metodo: 'PIX',
      idempotencyKey: input.txid,
      ...(postback ? { metadata: { postback_url: postback } } : {}),
    };
    const send = () => this.request('POST', '/pagamentos', body);
    let r = await send().catch(() => null);
    // Sem resposta ou com falha do servidor, repete uma vez: a mesma idempotencyKey devolve a mesma venda.
    // 502 e 503 são respostas da própria Medusa (nenhuma adquirente aceitou): repetir não muda nada.
    if (!r || (r.status >= 500 && !r.json?.message)) r = await send().catch(() => null);
    const sale = r?.json?.venda;
    if (!r || r.status >= 300 || !sale?.id || !r.json.pixCopiaECola) {
      console.error(`Medusa respondeu ${r?.status ?? 'sem resposta'} ao criar a cobrança`, r?.json?.code ?? '', reasonOf(r?.json, payer.name));
      if (r?.json?.code === 'PAYER_PHONE_INVALID') throw new AppError('Confira o celular do comprador, com DDD.', 400, 'invalid_customer');
      throw unavailable();
    }
    // No Modo Teste da Medusa a venda nasce aprovada sem dinheiro nenhum: nunca pode virar uma cobrança de verdade.
    if (sale.simulada) {
      console.error('Medusa em Modo Teste: cobrança recusada', input.txid);
      throw unavailable();
    }
    if (cents(sale.valor) !== input.amountCents) {
      console.error('Medusa devolveu a cobrança com outro valor', input.txid);
      throw unavailable();
    }
    const expires = Date.parse(r.json.pixExpiresAt ?? '');
    return { providerChargeId: String(sale.id), copyPaste: r.json.pixCopiaECola, expiresAt: Number.isNaN(expires) ? null : new Date(expires).toISOString() };
  }

  async getCharge(id: string, fresh = false): Promise<ChargeStatus> {
    const last = this.seen.get(id);
    if (!fresh && last && Date.now() - last.at < FRESH_MS) return last.status;
    if (Date.now() < this.pausedUntil) throw new Error('Medusa: limite de consultas atingido, aguardando.');
    const { status, json } = await this.request('GET', `/pagamentos/${encodeURIComponent(id)}`);
    const sale = json?.venda ?? json;
    if (status >= 300 || typeof sale?.status !== 'string') throw new Error(`Medusa respondeu ${status} ao consultar a cobrança`);
    const result = readStatus(sale);
    if (this.seen.size >= MAX_CACHED) this.seen.clear();
    this.seen.set(id, { at: Date.now(), status: result });
    return result;
  }

  async payout(): Promise<{ ref: string }> {
    throw new ProviderNotAvailable('Saque por Pix ainda não está disponível na Medusa.');
  }
}

function readStatus(sale: any): ChargeStatus {
  if (sale.status === 'aprovado' && !sale.simulada) return { state: 'paid', amountCents: cents(sale.valor) };
  if (sale.status === 'recusado') return { state: 'cancelled' };
  // Pendente ainda pode ser paga. Estornada e venda de teste não viram venda. Situação que não conhecemos fica no registro.
  if (!['pendente', 'aprovado', 'estornado'].includes(sale.status)) console.error(`Medusa devolveu uma situação desconhecida: ${String(sale.status).slice(0, 40)}`);
  return { state: 'pending' };
}
