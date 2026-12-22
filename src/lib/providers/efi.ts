import https from 'node:https';
import { ProviderNotAvailable, allowWithoutSplit, type ChargeRequest, type ChargeResult, type ChargeStatus, type PixProvider, type ProviderCapabilities } from './types';

/**
 * Adaptador da Efí (API Pix). Autenticação: OAuth2 client credentials + certificado mTLS (.p12) em toda requisição.
 * Credenciais só por variáveis de ambiente (nunca no código nem no chat):
 *   EFI_CLIENT_ID, EFI_CLIENT_SECRET, EFI_CERT_P12_BASE64, EFI_CERT_PASSWORD (pode ser vazia),
 *   EFI_PIX_KEY (chave Pix da conta integradora), EFI_SANDBOX=true|false (padrão: true).
 *
 * Capacidades: tudo `false` até a Efí confirmar por escrito e no sandbox. Só então alterar aqui.
 */
export interface EfiConfig {
  clientId: string;
  clientSecret: string;
  pfx: Buffer;
  passphrase: string;
  pixKey: string;
  sandbox: boolean;
}

export function efiConfigFromEnv(env: NodeJS.ProcessEnv = process.env): EfiConfig | null {
  const clientId = env.EFI_CLIENT_ID;
  const clientSecret = env.EFI_CLIENT_SECRET;
  const certB64 = env.EFI_CERT_P12_BASE64;
  const pixKey = env.EFI_PIX_KEY;
  if (!clientId || !clientSecret || !certB64 || !pixKey) return null;
  return {
    clientId,
    clientSecret,
    pfx: Buffer.from(certB64, 'base64'),
    passphrase: env.EFI_CERT_PASSWORD ?? '',
    pixKey,
    sandbox: (env.EFI_SANDBOX ?? 'true') !== 'false',
  };
}

const NOT_YET = (what: string) =>
  new ProviderNotAvailable(`${what} ainda não está disponível: aguardando confirmação da Efí.`);

export class EfiProvider implements PixProvider {
  readonly name = 'efi';
  readonly capabilities: ProviderCapabilities = { subaccount: false, split: false, payout: false };
  private token: { value: string; expiresAt: number } | null = null;

  /**
   * `endpoint` só existe para testes locais (servidor simulado com mTLS). Em produção fica no padrão da Efí.
   */
  constructor(
    private readonly cfg: EfiConfig,
    private readonly endpoint?: { host: string; port: number; ca?: Buffer },
  ) {}

  private get host(): string {
    return this.endpoint?.host ?? (this.cfg.sandbox ? 'pix-h.api.efipay.com.br' : 'pix.api.efipay.com.br');
  }

  /** Requisição HTTPS com o certificado de cliente (mTLS). */
  private request(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; json: any }> {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    return new Promise((resolve, reject) => {
      const req = https.request(
        {
          host: this.host,
          port: this.endpoint?.port ?? 443,
          ca: this.endpoint?.ca,
          path,
          method,
          pfx: this.cfg.pfx,
          passphrase: this.cfg.passphrase,
          timeout: 20_000,
          headers: {
            accept: 'application/json',
            ...(payload ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {}),
            ...headers,
          },
        },
        (res) => {
          let raw = '';
          res.setEncoding('utf8');
          res.on('data', (c) => (raw += c));
          res.on('end', () => {
            let json: any = null;
            try {
              json = raw ? JSON.parse(raw) : null;
            } catch {
              json = null;
            }
            if ((res.statusCode ?? 0) >= 400) {
              // Nunca registrar o corpo inteiro de erro de autenticação.
              reject(new Error(`Efí respondeu ${res.statusCode} em ${method} ${path}`));
              return;
            }
            resolve({ status: res.statusCode ?? 0, json });
          });
        },
      );
      req.on('timeout', () => req.destroy(new Error('Efí: tempo esgotado')));
      req.on('error', reject);
      if (payload) req.write(payload);
      req.end();
    });
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 30_000) return this.token.value;
    const basic = Buffer.from(`${this.cfg.clientId}:${this.cfg.clientSecret}`).toString('base64');
    const { json } = await this.request('POST', '/oauth/token', { grant_type: 'client_credentials' }, { authorization: `Basic ${basic}` });
    if (!json?.access_token) throw new Error('Efí: resposta de autenticação sem token.');
    this.token = { value: json.access_token, expiresAt: Date.now() + Number(json.expires_in ?? 3600) * 1000 };
    return this.token.value;
  }

  private async authed(method: string, path: string, body?: unknown) {
    const token = await this.accessToken();
    return this.request(method, path, body, { authorization: `Bearer ${token}` });
  }

  async createSubaccount(): Promise<{ ref: string }> {
    throw NOT_YET('Criação de subconta por API');
  }

  async createCharge(input: ChargeRequest): Promise<ChargeResult> {
    if (!this.capabilities.split && !allowWithoutSplit()) {
      // Sem split, o dinheiro inteiro fica na conta da plataforma. Só com PIX_ALLOW_WITHOUT_SPLIT ligada.
      throw NOT_YET('Cobrança com divisão para a subconta do lojista');
    }
    const { json } = await this.authed('PUT', `/v2/cob/${encodeURIComponent(input.txid)}`, {
      calendario: { expiracao: input.expiresInSeconds },
      valor: { original: (input.amountCents / 100).toFixed(2) },
      chave: this.cfg.pixKey,
      solicitacaoPagador: input.description.slice(0, 140),
    });
    return { providerChargeId: json.txid, copyPaste: json.pixCopiaECola };
  }

  async getCharge(txid: string): Promise<ChargeStatus> {
    const { json } = await this.authed('GET', `/v2/cob/${encodeURIComponent(txid)}`);
    const pix = Array.isArray(json.pix) ? json.pix[0] : undefined;
    if (json.status === 'CONCLUIDA') {
      return { state: 'paid', amountCents: Math.round(Number(pix?.valor ?? json.valor?.original ?? 0) * 100), endToEndId: pix?.endToEndId ?? null };
    }
    if (String(json.status).startsWith('REMOVIDA')) return { state: 'cancelled' };
    const expiresAt = new Date(json.calendario?.criacao ?? 0).getTime() + Number(json.calendario?.expiracao ?? 0) * 1000;
    if (expiresAt && expiresAt < Date.now()) return { state: 'expired' };
    return { state: 'pending' };
  }

  async payout(): Promise<{ ref: string }> {
    throw NOT_YET('Saque por Pix da subconta');
  }
}
