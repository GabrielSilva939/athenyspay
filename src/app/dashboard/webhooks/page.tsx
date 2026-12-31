import Link from 'next/link';
import Form from 'next/form';
import { ConsumeSecret } from '@/components/consume-secret';
import { requireMerchant, readOneTimeSecret } from '@/lib/auth';
import { db } from '@/lib/db';
import { WEBHOOK_EVENTS, deliveryStats24h, listDeliveries, listWebhooks } from '@/lib/domain/webhooks';
import { CAKTO_EVENTS, ORDER_EVENTS, sampleBody } from '@/lib/domain/webhook-orders';
import { listProducts } from '@/lib/domain/products';
import { hasPermission } from '@/lib/permissions';
import { WebhookForm } from '@/components/webhook-form';
import { createOrderWebhookAction, testWebhookAction } from './actions';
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
  ...Object.fromEntries(CAKTO_EVENTS.map((e) => [e.id, e.label])),
  test: 'Evento de teste',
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
  const { merchant, role } = await requireMerchant();
  const sp = await searchParams;
  const canManage = hasPermission(role, 'webhooks.manage');
  const allEvents = [...ORDER_EVENTS.map((e) => e.id as string), ...WEBHOOK_EVENTS, 'test'];
  const status = (['failed', 'pending', 'delivered'] as const).find((s) => s === sp.status) ?? '';
  const event = allEvents.find((e) => e === sp.event) ?? '';
  const paymentId = (sp.payment ?? '').replace(/[^A-Za-z0-9_]/g, '').slice(0, 64);
  const deliveriesOf = (endpointId: string) => listDeliveries({ merchantId: merchant.id, status, event, endpointId, paymentId, limit: 100 });
  const [hooks, stats, products, early] = await Promise.all([listWebhooks(merchant.id), deliveryStats24h(merchant.id), listProducts(merchant.id), sp.endpoint ? null : deliveriesOf('')]);
  const endpoints = hooks as EndpointRow[];
  const endpointId = endpoints.find((e) => e.id === sp.endpoint)?.id ?? '';
  const deliveries = early ?? (await deliveriesOf(endpointId));
  const filtered = Boolean(status || event || endpointId || paymentId);
  const secret = await readOneTimeSecret('webhook_secret');
  const samples: Record<string, string> = {};
  for (const e of ORDER_EVENTS) for (const m of ['individual', 'grouped'] as const) samples[`${e.id}:${m}`] = sampleBody(e.id, 'sua-chave-secreta', m);
  const productName = new Map(products.map((p) => [p.id, p.name]));

  return (
    <>
      <PageHead title="Webhooks" description="Configure as integrações com os seus apps. Os números abaixo são das últimas 24 horas." />
      <Flash ok={sp.ok} erro={sp.erro} />

      {secret ? (
        <div className="notice" style={{ marginBottom: 16 }}>
          <strong>Segredo de assinatura do endpoint da API.</strong> Não será exibido novamente.
          <div className="code" style={{ color: 'var(--text)', margin: '8px 0' }}>{secret}</div>
          <CopyButton text={secret} label="Copiar segredo" className="btn btn-primary btn-sm" />
          <ConsumeSecret />
        </div>
      ) : null}

      <div className="wh-kpis">
        <div><b>{stats.sent}</b><span>Enviados</span></div>
        <div><b className="ok">{stats.delivered}</b><span>Entregues</span></div>
        <div><b className="warn">{stats.pending}</b><span>Em processamento</span></div>
        <div><b className="bad">{stats.failed}</b><span>Falharam</span></div>
      </div>

      <div className="spread section" style={{ alignItems: 'center' }}>
        <h2 style={{ margin: 0 }}>Meus webhooks ({hooks.length})</h2>
        <WebhookForm
          action={createOrderWebhookAction}
          events={CAKTO_EVENTS}
          soon={[]}
          products={products.map((p) => ({ id: p.id, name: p.name }))}
          samples={samples}
          disabled={!canManage}
        />
      </div>

      {hooks.length === 0 ? (
        <Empty>Nenhum webhook ainda. Crie um para acompanhar as vendas e os eventos.</Empty>
      ) : (
        <div className="wh-list">
          {hooks.map((h) => {
            const evs = JSON.parse(h.events) as string[];
            const prods = h.product_ids ? (JSON.parse(h.product_ids) as string[]) : [];
            return (
              <div className="wh-item" key={h.id}>
                <div className="wh-item-main">
                  <strong>{h.name ?? 'Endpoint da API'}</strong>
                  {!h.name ? <span className="badge">Formato da API (payment.*)</span> : <span className="badge badge-orange">{h.mode === 'grouped' ? 'Agrupado' : 'Individual'}</span>}
                  <div className="mono small" style={{ wordBreak: 'break-all' }}>{h.url}</div>
                  <div className="small muted">
                    {evs.map((e) => EVENT_HELP[e] ?? e).join(' · ')}
                    {h.name ? <> · {prods.length ? prods.map((id) => productName.get(id) ?? id).join(', ') : 'Todos os produtos'}</> : null}
                  </div>
                  {h.name && canManage ? (
                    <div className="row small" style={{ gap: 8, marginTop: 6 }}>
                      <span className="muted">Chave secreta:</span> <span className="mono">••••••••{h.secret.slice(-4)}</span>
                      <CopyButton text={h.secret} label="Copiar" className="btn-sm" />
                    </div>
                  ) : null}
                </div>
                {canManage ? (
                  <div className="wh-item-actions">
                    {h.name ? (
                      <form action={testWebhookAction} className="row" style={{ gap: 6 }}>
                        <input type="hidden" name="id" value={h.id} />
                        <select name="event" aria-label="Evento de teste" defaultValue={evs[0]}>
                          {ORDER_EVENTS.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
                        </select>
                        <button className="btn-sm" type="submit">Testar</button>
                      </form>
                    ) : null}
                    <form action={deactivateWebhookAction}>
                      <input type="hidden" name="id" value={h.id} />
                      <button className="btn-sm btn-danger" type="submit">Desativar</button>
                    </form>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      <details className="section">
        <summary className="small muted" style={{ cursor: 'pointer' }}>Criar endpoint no formato da API (payment.*), para quem integra pela API da Athenys</summary>
        <form action={createWebhookAction} style={{ marginTop: 12, maxWidth: 560 }}>
          <label>
            URL HTTPS de destino
            <input name="url" type="url" required placeholder="https://seusite.com.br/webhooks/athenys" />
          </label>
          {WEBHOOK_EVENTS.map((ev) => (
            <label className="check" key={ev}>
              <input type="checkbox" name="events" value={ev} defaultChecked={ev === 'payment.paid'} /> <span className="mono">{ev}</span>
              <span className="small muted">({EVENT_HELP[ev]})</span>
            </label>
          ))}
          <button className="btn" type="submit" disabled={!canManage}>Criar endpoint da API</button>
        </form>
      </details>

      <div className="section">
        <h2>Atividades recentes</h2>
        <p className="small muted">Cada entrega leva os cabeçalhos <code>x-athenys-timestamp</code> e <code>x-athenys-signature: v1=HMAC-SHA256(chave, &quot;timestamp.corpo&quot;)</code>, e o campo <code>secret</code> no corpo, como na Cakto.</p>
        <Form key={`${status}|${event}|${endpointId}|${paymentId}`} className="inline-form" action="/dashboard/webhooks" style={{ marginBottom: 12 }}>
          <select name="status" defaultValue={status} aria-label="Status">
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
          <select name="event" defaultValue={event} aria-label="Evento">
            <option value="">Todos os eventos</option>
            {allEvents.map((ev) => (
              <option key={ev} value={ev}>{EVENT_HELP[ev] ?? ev}</option>
            ))}
          </select>
          <select name="endpoint" defaultValue={endpointId} aria-label="Endpoint">
            <option value="">Todos os endpoints</option>
            {endpoints.map((e) => (
              <option key={e.id} value={e.id}>{(e as { name?: string | null }).name ?? e.url}</option>
            ))}
          </select>
          <input name="payment" defaultValue={paymentId} placeholder="ID da cobrança (pay_...)" aria-label="ID da cobrança" />
          <button type="submit" className="btn-sm">Filtrar</button>
          {filtered ? <Link className="btn-sm btn-quiet" href="/dashboard/webhooks">Limpar</Link> : null}
        </Form>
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
                    <td className="small">{EVENT_HELP[d.event] ?? d.event}</td>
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
