import Form from 'next/form';
import Link from 'next/link';
import { requireMerchant } from '@/lib/auth';
import { CopyButton } from '@/components/client-ui';
import { Flash, PageHead } from '@/components/ui';
import { AppForm } from '@/components/app-form';
import { APPS, appById } from '@/lib/apps-catalog';
import { countAppsByType, listApps, recentAppDeliveries } from '@/lib/domain/apps';
import { CAKTO_EVENTS } from '@/lib/domain/webhook-orders';
import { listProducts } from '@/lib/domain/products';
import { hasPermission } from '@/lib/permissions';
import { formatDateTime } from '@/lib/util';
import { createAppAction, removeAppAction, resendAppAction, testAppAction } from './actions';
import './apps.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Apps' };

/** Checkouts de fora que vão ter a Athenys na lista de gateways. Quem faz a integração é a Athenys, não o lojista. */
const CHECKOUTS = [
  { id: 'zedy', name: 'Zedy', color: '#19c792' },
  { id: 'vega', name: 'Vega', color: '#8f7bff' },
];

const DELIVERY_STATUS: Record<string, { label: string; badge: string }> = {
  delivered: { label: 'Entregue', badge: 'badge-success' },
  pending: { label: 'Tentando de novo', badge: 'badge-warn' },
  failed: { label: 'Falhou', badge: 'badge-danger' },
};

export default async function IntegrationsPage({
  searchParams,
}: {
  searchParams: Promise<{ app?: string; q?: string; produto?: string; ok?: string; erro?: string }>;
}) {
  const { merchant, role } = await requireMerchant();
  const sp = await searchParams;
  const canManage = hasPermission(role, 'webhooks.manage');
  const open = sp.app ? appById(sp.app) : undefined;
  const [counts, products, rows, deliveries] = await Promise.all([
    countAppsByType(merchant.id),
    listProducts(merchant.id),
    open ? listApps(merchant.id, open.id) : Promise.resolve([]),
    open ? recentAppDeliveries(merchant.id, open.id) : Promise.resolve([]),
  ]);
  const q = (sp.q ?? '').trim().toLowerCase().slice(0, 60);
  const prodFilter = products.find((p) => p.id === sp.produto)?.id ?? '';
  const visible = rows.filter((r) => {
    if (q && !r.name.toLowerCase().includes(q) && !r.url.toLowerCase().includes(q)) return false;
    if (prodFilter) {
      const ids = JSON.parse(r.product_ids) as string[];
      if (ids.length && !ids.includes(prodFilter)) return false;
    }
    return true;
  });
  const productName = new Map(products.map((p) => [p.id, p.name]));
  const eventLabel = new Map(CAKTO_EVENTS.map((e) => [e.id, e.label]));
  const readyEvents = new Set(CAKTO_EVENTS.filter((e) => e.ready).map((e) => e.id));
  return (
    <>
      <PageHead title="Apps" description="Conecte a Athenys aos apps que você já usa: área de membros, nota fiscal, e-mail, WhatsApp e rastreamento." />
      <Flash ok={sp.ok} erro={sp.erro} />

      <div className="apps-grid">
        {APPS.map((a) => (
          <Link key={a.id} href={`/dashboard/integracoes?app=${a.id}`} className={`app-tile app-tile-${a.id}`} aria-label={`${a.name}: ${a.category}`}>
            <span className="app-word" style={{ color: a.color }}>{a.name}</span>
            {counts[a.id] ? <span className="app-count">{counts[a.id]} ativa{counts[a.id] > 1 ? 's' : ''}</span> : null}
          </Link>
        ))}
        <Link href="/dashboard/webhooks" className="app-tile app-tile-muted" aria-label="Webhooks">
          <span className="app-word">webhooks</span>
        </Link>
      </div>

      {open ? (
        <div className="app-drawer-wrap">
          <Link href="/dashboard/integracoes" className="app-drawer-backdrop" aria-label="Fechar" />
          <aside className="app-drawer" role="dialog" aria-modal="true" aria-labelledby="app-drawer-title">
            <div className="spread" style={{ alignItems: 'flex-start' }}>
              <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
                <Link href="/dashboard/integracoes" className="app-drawer-close" aria-label="Fechar">›</Link>
                <div>
                  <h2 id="app-drawer-title" style={{ margin: 0 }}>{open.name}</h2>
                  <div className="small muted">Configure as integrações com os seus apps</div>
                </div>
              </div>
              <AppForm
                appId={open.id}
                action={createAppAction}
                events={CAKTO_EVENTS}
                products={products.map((p) => ({ id: p.id, name: p.name }))}
                disabled={!canManage}
              />
            </div>
            <p className="small muted" style={{ margin: '14px 0 0' }}>
              {open.description}
            </p>
            {open.confirmed ? null : (
              <p className="app-note">Conexão em testes. Depois de conectar, use o botão Testar para conferir se o {open.name} recebeu a venda.</p>
            )}

            <details className="app-steps" open={rows.length === 0}>
              <summary>Como conectar</summary>
              <ol>{open.steps.map((s) => <li key={s}>{s}</li>)}</ol>
              {open.productIds ? (
                <div className="app-ids">
                  <strong className="small">ID dos seus produtos</strong>
                  {products.length === 0 ? <div className="small muted">Você ainda não tem produtos. <Link href="/dashboard/produtos">Criar produto</Link></div> : null}
                  {products.map((p) => (
                    <div className="app-id" key={p.id}>
                      <div style={{ minWidth: 0 }}>
                        <div className="small">{p.name}</div>
                        <code className="mono small muted">{p.id}</code>
                      </div>
                      <CopyButton text={p.id} label="Copiar" className="btn-sm" />
                    </div>
                  ))}
                </div>
              ) : null}
            </details>

            <Form key={`${sp.q}|${prodFilter}`} className="app-filters" action="/dashboard/integracoes">
              <input type="hidden" name="app" value={open.id} />
              <input name="q" defaultValue={sp.q ?? ''} placeholder="Pesquisar" aria-label="Pesquisar" />
              <select name="produto" defaultValue={prodFilter} aria-label="Filtrar por produto">
                <option value="">Filtrar por produto</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <button className="btn-sm" type="submit">Filtrar</button>
            </Form>

            <div className="app-table">
              <div className="app-table-head"><span>Nome</span><span>URL</span></div>
              {visible.length === 0 ? <div className="app-table-empty">Nenhum registro encontrado</div> : null}
              {visible.map((r) => {
                const evs = JSON.parse(r.events) as string[];
                const prods = JSON.parse(r.product_ids) as string[];
                const testable = evs.filter((e) => readyEvents.has(e));
                return (
                  <div className="app-table-row" key={r.endpoint_id}>
                    <div style={{ minWidth: 0 }}>
                      <strong>{r.name}</strong>
                      <div className="small muted">
                        {prods.length ? prods.map((id) => productName.get(id) ?? id).join(', ') : 'Todos os produtos'} · desde {formatDateTime(r.created_at)}
                      </div>
                      <div className="small muted">{evs.map((e) => eventLabel.get(e) ?? e).join(' · ')}</div>
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div className="mono small" style={{ wordBreak: 'break-all' }}>{r.url}</div>
                      {canManage ? (
                        <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                          {testable.length ? (
                            <form action={testAppAction} className="row" style={{ gap: 6 }}>
                              <input type="hidden" name="app" value={open.id} />
                              <input type="hidden" name="id" value={r.endpoint_id} />
                              <select name="event" aria-label="Evento de teste" defaultValue={testable.includes('purchase_approved') ? 'purchase_approved' : testable[0]}>
                                {testable.map((e) => <option key={e} value={e}>{eventLabel.get(e) ?? e}</option>)}
                              </select>
                              <button className="btn-sm" type="submit">Testar</button>
                            </form>
                          ) : null}
                          <form action={removeAppAction}>
                            <input type="hidden" name="app" value={open.id} />
                            <input type="hidden" name="id" value={r.endpoint_id} />
                            <button className="btn-sm btn-danger" type="submit">Remover</button>
                          </form>
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
            {rows.length && open.testNote ? <p className="small muted" style={{ marginTop: 10 }}>{open.testNote}</p> : null}

            {deliveries.length ? (
              <section style={{ marginTop: 22 }}>
                <h3 style={{ margin: '0 0 4px' }}>Últimos envios</h3>
                {deliveries.map((d) => {
                  const st = DELIVERY_STATUS[d.status] ?? { label: d.status, badge: '' };
                  return (
                    <div className="app-send" key={d.id}>
                      <div style={{ minWidth: 0 }}>
                        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                          <strong className="small">{eventLabel.get(d.event) ?? d.event}</strong>
                          <span className={`badge ${st.badge}`}>{st.label}</span>
                        </div>
                        <div className="small muted">{formatDateTime(d.created_at)}</div>
                        {d.status !== 'delivered' && d.last_error ? <div className="small app-send-error">{d.last_error}</div> : null}
                      </div>
                      {canManage && d.status !== 'delivered' ? (
                        <form action={resendAppAction}>
                          <input type="hidden" name="app" value={open.id} />
                          <input type="hidden" name="id" value={d.id} />
                          <button className="btn-sm" type="submit">Reenviar</button>
                        </form>
                      ) : null}
                    </div>
                  );
                })}
              </section>
            ) : null}
            {open.helpUrl ? (
              <p className="small muted" style={{ marginTop: 14 }}>
                Ainda não tem conta? <a href={open.helpUrl} target="_blank" rel="noreferrer">Conheça o {open.name}</a>.
              </p>
            ) : null}
          </aside>
        </div>
      ) : null}

      <section className="section" style={{ marginTop: 34 }}>
        <h2 style={{ margin: '0 0 4px' }}>Checkouts</h2>
        <p className="small muted" style={{ margin: '0 0 14px' }}>
          Em breve você vai poder escolher a Athenys como gateway dentro destes checkouts.
        </p>
        <div className="apps-grid">
          {CHECKOUTS.map((c) => (
            <div key={c.id} className="app-tile app-tile-soon">
              <span className="app-word" style={{ color: c.color }}>{c.name}</span>
              <span className="app-count app-count-soon">Em breve</span>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
