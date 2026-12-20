import { ConsumeSecret } from '@/components/consume-secret';
import { requireMerchant, readOneTimeSecret } from '@/lib/auth';
import { db } from '@/lib/db';
import { WEBHOOK_EVENTS, listDeliveries } from '@/lib/domain/webhooks';
import { createWebhookAction, deactivateWebhookAction, resendWebhookAction } from '../actions';
import { CopyButton } from '@/components/client-ui';
import { Empty, Flash, PageHead } from '@/components/ui';
import { formatDateTime } from '@/lib/util';
import type { EndpointRow } from '@/lib/types';

export const dynamic = 'force-dynamic';

const EVENT_HELP: Record<string, string> = {
  'payment.created': 'Cobrança criada',
  'payment.paid': 'Pix pago',
  'payment.expired': 'Cobrança expirou',
  'payment.refunded': 'Reembolso',
  'withdrawal.updated': 'Saque mudou de status',
};

const STATUS_OPTIONS = [
  { value: '', label: 'Todos os status' },
  { value: 'failed', label: 'Falhou' },
  { value: 'pending', label: 'Pendente' },
  { value: 'delivered', label: 'Entregue' },
];

function prettyPayload(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

export default async function WebhooksPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; erro?: string; status?: string; event?: string; endpoint?: string; payment?: string }>;
}) {
  const { merchant } = await requireMerchant();
  const sp = await searchParams;
  const endpoints = await db().all<EndpointRow>(
    'SELECT * FROM webhook_endpoints WHERE merchant_id = ? AND active = 1 ORDER BY created_at DESC',
    [merchant.id],
  );
  const status = (['failed', 'pending', 'delivered'] as const).find((s) => s === sp.status) ?? '';
  const event = WEBHOOK_EVENTS.find((e) => e === sp.event) ?? '';
  const endpointId = endpoints.find((e) => e.id === sp.endpoint)?.id ?? '';
  const paymentId = (sp.payment ?? '').replace(/[^A-Za-z0-9_]/g, '').slice(0, 64);
  const deliveries = await listDeliveries({ merchantId: merchant.id, status, event, endpointId, paymentId, limit: 100 });
  const filtered = Boolean(status || event || endpointId || paymentId);
  const secret = await readOneTimeSecret('webhook_secret');

  return (
    <>
      <PageHead title="Webhooks" description="Receba eventos em tempo real no seu servidor. Cada entrega é assinada com HMAC-SHA256." />
      <Flash ok={sp.ok} erro={sp.erro} />

      {secret ? (
        <div className="card" style={{ borderColor: 'var(--orange)', marginBottom: 16 }}>
          <h2>Segredo de assinatura</h2>
          <p>Use este segredo para validar a assinatura do cabeçalho <code>chacalpay-signature</code>. Não será exibido novamente.</p>
          <div className="code" style={{ color: 'var(--text)' }}>{secret}</div>
          <div style={{ marginTop: 10 }}>
            <CopyButton text={secret} label="Copiar segredo" className="btn btn-primary btn-sm" />
          </div>
          <ConsumeSecret />
        </div>
      ) : null}

      <div className="grid grid-2">
        <div className="card">
          <h2>Novo endpoint</h2>
          <form action={createWebhookAction}>
            <label>
              URL HTTPS de destino
              <input name="url" type="url" required placeholder="https://seusite.com.br/webhooks/chacalpay" />
            </label>
            <div className="small muted" style={{ marginBottom: 6 }}>Eventos</div>
            {WEBHOOK_EVENTS.map((ev) => (
              <label className="check" key={ev}>
                <input type="checkbox" name="events" value={ev} defaultChecked={ev === 'payment.paid'} /> <span className="mono">{ev}</span>
                <span className="small muted">— {EVENT_HELP[ev]}</span>
              </label>
            ))}
            <button className="btn-primary" type="submit">Criar endpoint</button>
          </form>
        </div>

        <div className="card">
          <h2>Endpoints ativos</h2>
          {endpoints.length === 0 ? (
            <Empty>Nenhum endpoint configurado.</Empty>
          ) : (
            endpoints.map((e) => (
              <div className="list-item" key={e.id}>
                <div style={{ minWidth: 0 }}>
                  <div className="mono" style={{ wordBreak: 'break-all' }}>{e.url}</div>
                  <div className="small muted">{(JSON.parse(e.events) as string[]).join(', ')}</div>
                </div>
                <form action={deactivateWebhookAction}>
                  <input type="hidden" name="id" value={e.id} />
                  <button className="btn-sm btn-danger" type="submit">Desativar</button>
                </form>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="card section">
        <h2>Log de entregas</h2>
        <form className="inline-form" action="/dashboard/webhooks" style={{ marginBottom: 12 }}>
          <select name="status" defaultValue={status} aria-label="Status">
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
          <select name="event" defaultValue={event} aria-label="Evento">
            <option value="">Todos os eventos</option>
            {WEBHOOK_EVENTS.map((ev) => (
              <option key={ev} value={ev}>{ev}</option>
            ))}
          </select>
          <select name="endpoint" defaultValue={endpointId} aria-label="Endpoint">
            <option value="">Todos os endpoints</option>
            {endpoints.map((e) => (
              <option key={e.id} value={e.id}>{e.url}</option>
            ))}
          </select>
          <input name="payment" defaultValue={paymentId} placeholder="ID da cobrança (pay_...)" aria-label="ID da cobrança" />
          <button type="submit" className="btn-sm">Filtrar</button>
          {filtered ? <a className="btn-sm" href="/dashboard/webhooks">Limpar</a> : null}
        </form>
        {deliveries.length === 0 ? (
          <Empty>{filtered ? 'Nenhuma entrega com estes filtros.' : 'Nenhuma entrega ainda.'}</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Quando</th>
                  <th>Evento</th>
                  <th>Destino</th>
                  <th>Resultado</th>
                  <th className="right">Ação</th>
                </tr>
              </thead>
              <tbody>
                {deliveries.map((d) => (
                  <tr key={d.id}>
                    <td className="small">{formatDateTime(d.created_at)}</td>
                    <td className="mono small">{d.event}</td>
                    <td className="small" style={{ maxWidth: 260, wordBreak: 'break-all' }}>{d.url}</td>
                    <td>
                      <span className={`badge ${d.status === 'delivered' ? 'badge-success' : d.status === 'failed' ? 'badge-danger' : 'badge-warn'}`}>
                        {d.status === 'delivered' ? 'Entregue' : d.status === 'failed' ? 'Falhou' : 'Pendente'}
                      </span>
                      <div className="small muted">
                        {d.last_status_code ? `HTTP ${d.last_status_code}` : ''} {d.last_error ?? ''} · {d.attempts} tentativa(s)
                      </div>
                    </td>
                    <td className="right" style={{ whiteSpace: 'nowrap' }}>
                      <details className="delivery-payload">
                        <summary className="btn-sm" style={{ display: 'inline-block', cursor: 'pointer' }}>Payload</summary>
                        <pre style={{ maxWidth: 420, whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{prettyPayload(d.payload)}</pre>
                      </details>
                      {d.status !== 'delivered' ? (
                        <form action={resendWebhookAction}>
                          <input type="hidden" name="id" value={d.id} />
                          <button className="btn-sm" type="submit">Reenviar</button>
                        </form>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
