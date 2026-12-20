import { AppError } from './util';
import { authenticateApiRequest } from './auth';
import { getMerchantById } from './domain/users';
import type { MerchantRow } from './types';
import { hasScope, scopeLabel, type ApiScope } from './api-scopes';

export function ok(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}

export function errorResponse(err: unknown): Response {
  if (err instanceof AppError) {
    return Response.json(
      { error: { type: 'invalid_request_error', code: err.code, message: err.message } },
      { status: err.status },
    );
  }
  console.error(err);
  return Response.json(
    { error: { type: 'api_error', code: 'internal_error', message: 'Erro interno. Tente novamente.' } },
    { status: 500 },
  );
}

export async function readJson(req: Request): Promise<Record<string, any>> {
  try {
    const body = await req.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('not object');
    return body;
  } catch {
    throw new AppError('Corpo da requisição deve ser um JSON válido.', 400, 'invalid_json');
  }
}

export interface ApiContext {
  merchant: MerchantRow;
  keyId: string;
}

/** Envolve um handler da API: autentica a chave, carrega o lojista e trata erros no formato padrão. */
export async function withApiAuth(req: Request, handler: (ctx: ApiContext) => Promise<Response>, scope?: ApiScope): Promise<Response> {
  try {
    const auth = await authenticateApiRequest(req);
    if (scope && !hasScope(auth.scopes, scope)) {
      throw new AppError(`Esta chave não tem o escopo ${scope} (${scopeLabel(scope)}).`, 403, 'insufficient_scope');
    }
    const merchant = await getMerchantById(auth.merchantId);
    if (!merchant) throw new AppError('Conta não encontrada.', 401, 'unauthorized');
    return await handler({ merchant, keyId: auth.keyId });
  } catch (err) {
    return errorResponse(err);
  }
}
