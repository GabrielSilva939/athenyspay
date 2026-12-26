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
import { appUrl, formatDateTime } from '@/lib/util';
import { createAppAction, removeAppAction, resendAppAction, testAppAction } from './actions';
import './apps.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Apps' };

const PARTNERS = [
  {
    name: 'Zedy',
    text: 'Só a Zedy pode incluir um gateway no painel dela. Peça pelo chat de suporte, no canto superior direito da sua conta Zedy.',
    link: { href: 'https://www.zedy.com.br', label: 'Abrir a Zedy' },
  },
  {
    name: 'Vega',
    text: 'Só a Vega pode incluir um gateway no painel dela. Peça ao comercial pelo WhatsApp, em dias úteis, das 9h às 18h.',
    link: { href: 'https://api.whatsapp.com/send?phone=551135007861', label: 'Abrir o WhatsApp da Vega' },
  },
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
  const base = appUrl();
  const partnerMessage = (platform: string) => `Olá, equipe ${platform}!

Somos da ${merchant.brand_name} e usamos o Athenys Pay como gateway de pagamentos Pix. Queremos ter o Athenys Pay como opção de gateway no painel da ${platform}. O que vocês precisam para cadastrar a integração, e qual é o prazo?

A API já está pronta:
• O lojista cola só a chave secreta (Authorization: Bearer sk_...)
• Criar cobrança Pix: POST ${base}/api/v1/payments (devolve QR Code e Pix copia e cola)
• Aviso automático por cobrança: enviem postback_url e external_reference na criação e recebam criado, pago, expirado e estornado
• Consultar cobrança: GET ${base}/api/v1/payments/{id}
• Estorno: POST ${base}/api/v1/payments/{id}/refund
• Especificação OpenAPI: ${base}/api/v1/openapi.json

Podemos ajudar nos testes com uma chave de homologação da nossa conta.

Obrigado!`;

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
              <p className="app-note">Em validação: ainda falta confirmar esta conexão com uma conta real do {open.name}. Use o botão Testar antes de contar com ela.</p>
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

            <form className="app-filters" method="get">
              <input type="hidden" name="app" value={open.id} />
              <input name="q" defaultValue={sp.q ?? ''} placeholder="Pesquisar" aria-label="Pesquisar" />
              <select name="produto" defaultValue={prodFilter} aria-label="Filtrar por produto">
                <option value="">Filtrar por produto</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <button className="btn-sm" type="submit">Filtrar</button>
            </form>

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

      <details className="section app-external">
        <summary><strong>Usar a Athenys como gateway em outros checkouts</strong> <span className="small muted">(Zedy, Vega e plataformas com API)</span></summary>
        <p className="small muted" style={{ margin: '4px 0 14px' }}>
          O checkout próprio da Athenys já funciona sem integração. Para vender por outro checkout, é ele que precisa incluir a Athenys na lista de gateways. A nossa API já está pronta para isso.
        </p>
        <div className="grid grid-2">
          {PARTNERS.map((p) => (
            <div className="card" key={p.name}>
              <div className="spread" style={{ alignItems: 'center' }}>
                <h2 style={{ margin: 0 }}>{p.name}</h2>
                <span className="badge badge-warn">Depende da {p.name}</span>
              </div>
              <p className="small muted" style={{ margin: '10px 0 14px' }}>{p.text}</p>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <CopyButton text={partnerMessage(p.name)} label="Copiar mensagem" className="btn btn-primary" />
                <a className="btn" href={p.link.href} target="_blank" rel="noreferrer">{p.link.label}</a>
              </div>
              <details className="app-more">
                <summary>Ver a mensagem</summary>
                <pre>{partnerMessage(p.name)}</pre>
              </details>
            </div>
          ))}
        </div>
        <p className="small muted" style={{ marginTop: 14 }}>
          Outra plataforma que aceite gateway por API pode usar a <Link href="/dashboard/docs">documentação</Link> e uma <Link href="/dashboard/api-keys">chave de API</Link> da sua conta.
        </p>
      </details>
    </>
  );
}
