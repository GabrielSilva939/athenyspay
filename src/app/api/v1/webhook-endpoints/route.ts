import { withApiAuth, readJson, ok } from '@/lib/api';
import { AppError } from '@/lib/util';
import { createEndpoint, deactivateEndpoint, WEBHOOK_EVENTS } from '@/lib/domain/webhooks';
import { db } from '@/lib/db';
import type { EndpointRow } from '@/lib/types';

export const dynamic = 'force-dynamic';

/** GET /api/v1/webhook-endpoints */
export async function GET(req: Request) {
  return withApiAuth(req, async ({ merchant }) => {
    const rows = await db().all<EndpointRow>(
      "SELECT * FROM webhook_endpoints WHERE merchant_id = ? AND active = 1 AND id NOT LIKE 'we\\_postback\\_%' ESCAPE '\\' ORDER BY created_at DESC",
      [merchant.id],
    );
    return ok({
      object: 'list',
      data: rows.map((r) => ({ id: r.id, object: 'webhook_endpoint', url: r.url, events: JSON.parse(r.events) })),
    });
  }, 'webhooks:read');
}

/** POST /api/v1/webhook-endpoints — o secret é exibido somente nesta resposta. */
export async function POST(req: Request) {
  return withApiAuth(req, async ({ merchant, keyId }) => {
    const body = await readJson(req);
    if (typeof body.url !== 'string') throw new AppError('Informe a URL do webhook.');
    const events: string[] = Array.isArray(body.events) ? body.events.map(String) : [];
    if (events.some((e) => !(WEBHOOK_EVENTS as readonly string[]).includes(e))) {
      throw new AppError(`Evento inválido. Use: ${WEBHOOK_EVENTS.join(', ')}.`);
    }
    const endpoint = await createEndpoint(merchant.id, body.url, events, keyId);
    return ok({ id: endpoint.id, object: 'webhook_endpoint', url: endpoint.url, events: endpoint.events, secret: endpoint.secret }, 201);
  }, 'webhooks:write');
}

/** DELETE /api/v1/webhook-endpoints?id=we_... */
export async function DELETE(req: Request) {
  return withApiAuth(req, async ({ merchant, keyId }) => {
    const id = new URL(req.url).searchParams.get('id') ?? '';
    if (!id) throw new AppError('Informe o id do endpoint.');
    await deactivateEndpoint(merchant.id, id, keyId);
    return ok({ id, object: 'webhook_endpoint', deleted: true });
  }, 'webhooks:write');
}
