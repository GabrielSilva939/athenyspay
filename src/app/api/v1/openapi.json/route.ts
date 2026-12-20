import { API_ENDPOINTS, API_GROUPS, API_VERSION, ERROR_DOC, WEBHOOK_EVENTS_DOC } from '@/lib/api-spec';
import { appUrl } from '@/lib/util';

export const dynamic = 'force-dynamic';

/** GET /api/v1/openapi.json — especificação OpenAPI 3.0 gerada a partir da mesma fonte da documentação. */
export async function GET() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const ep of API_ENDPOINTS) {
    const pathKey = ep.path.split('?')[0];
    const pathParams = ep.params
      .filter((p) => p.in === 'path')
      .map((p) => ({ name: p.name, in: 'path', required: true, description: p.description, schema: { type: 'string' } }));
    const queryParams = ep.params
      .filter((p) => p.in === 'query')
      .map((p) => ({ name: p.name, in: 'query', required: p.required, description: p.description, schema: { type: p.type === 'integer' ? 'integer' : 'string' } }));
    const headerParams = ep.params
      .filter((p) => p.in === 'header')
      .map((p) => ({ name: p.name, in: 'header', required: p.required, description: p.description, schema: { type: 'string' } }));
    const bodyProps = Object.fromEntries(
      ep.params
        .filter((p) => p.in === 'body')
        .map((p) => [p.name, { description: p.description, type: p.type === 'string[]' ? 'array' : p.type === 'date' ? 'string' : p.type, ...(p.type === 'string[]' ? { items: { type: 'string' } } : {}) }]),
    );
    const bodyRequired = ep.params.filter((p) => p.in === 'body' && p.required).map((p) => p.name);
    const operation: Record<string, unknown> = {
      tags: [API_GROUPS.find((g) => g.id === ep.group)?.title ?? ep.group],
      summary: ep.summary,
      description: ep.description,
      parameters: [...pathParams, ...queryParams, ...headerParams],
      responses: {
        '200': { description: 'Sucesso', content: { 'application/json': { example: ep.responseExample } } },
        ...Object.fromEntries(
          ep.errors.map((e) => [String(e.status), { description: `${e.code}: ${e.meaning}` }]),
        ),
      },
      security: [{ bearerAuth: [] }],
    };
    if (Object.keys(bodyProps).length > 0) {
      operation.requestBody = {
        required: bodyRequired.length > 0,
        content: {
          'application/json': {
            schema: { type: 'object', properties: bodyProps, required: bodyRequired },
            ...(ep.requestExample ? { example: ep.requestExample } : {}),
          },
        },
      };
    }
    paths[pathKey] = { ...(paths[pathKey] ?? {}), [ep.method.toLowerCase()]: operation };
  }

  const spec = {
    openapi: '3.0.3',
    info: {
      title: 'Athenys Pay API',
      version: API_VERSION,
      description:
        'API de cobranças Pix, cupons, saldo, saques e webhooks. Valores monetários são inteiros em centavos. Autenticação: Bearer com chave secreta.',
    },
    servers: [{ url: `${appUrl()}/api/${API_VERSION}` }],
    tags: API_GROUPS.filter((g) => g.id !== 'intro').map((g) => ({ name: g.title })),
    paths,
    components: {
      securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', description: 'Chave secreta sk_test_... ou sk_live_...' } },
      schemas: {
        WebhookEvents: { type: 'string', enum: WEBHOOK_EVENTS_DOC.map((e) => e.type) },
        Error: { type: 'object', properties: { error: { type: 'object', properties: { type: { type: 'string' }, code: { type: 'string' }, message: { type: 'string' } } } } },
      },
    },
    'x-error-codes': ERROR_DOC,
  };

  return Response.json(spec, { headers: { 'cache-control': 'public, max-age=300' } });
}
