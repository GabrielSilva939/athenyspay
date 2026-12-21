import Link from 'next/link';
import { requireMerchant } from '@/lib/auth';
import { CopyButton } from '@/components/client-ui';
import { Flash, PageHead } from '@/components/ui';
import { AppForm } from '@/components/app-form';
import { APPS, appById } from '@/lib/apps-catalog';
import { countAppsByType, listApps } from '@/lib/domain/apps';
import { CAKTO_EVENTS } from '@/lib/domain/webhook-orders';
import { listProducts } from '@/lib/domain/products';
import { hasPermission } from '@/lib/permissions';
import { appUrl, formatDateTime } from '@/lib/util';
import { createAppAction, removeAppAction, testAppAction } from './actions';
import './apps.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Apps' };

type Platform = { name: string; status: 'ready' | 'waiting'; text: string };

const PLATFORMS: Platform[] = [
  {
    name: 'Checkout Athenys',
    status: 'ready',
    text: 'Nativo. Cada produto ou link já tem checkout próprio com order bump, cupom, pixels, contador, garantia e depoimentos.',
  },
  {
    name: 'Zedy',
    status: 'waiting',
    text: 'Na Zedy os gateways são integrações nativas do painel deles. Para o Athenys aparecer lá, a Zedy precisa cadastrar a integração. Envie a mensagem abaixo para o comercial ou suporte da Zedy.',
  },
  {
    name: 'Vega Checkout',
    status: 'waiting',
    text: 'Como na Zedy, os gateways da Vega são cadastrados por ela (área Aplicativos). A mesma mensagem abaixo serve para pedir a integração ao suporte da Vega, trocando o nome.',
  },
  {
    name: 'Outros checkouts e lojas',
    status: 'waiting',
    text: 'Qualquer plataforma que aceite gateway próprio (por API) pode integrar o Athenys com a documentação abaixo. Plataformas fechadas precisam criar a integração do lado delas, como a Zedy.',
  },
];

export default async function IntegrationsPage({
  searchParams,
}: {
  searchParams: Promise<{ app?: string; q?: string; produto?: string; ok?: string; erro?: string }>;
}) {
  const { merchant, role } = await requireMerchant();
  const sp = await searchParams;
  const canManage = hasPermission(role, 'webhooks.manage');
  const open = sp.app ? appById(sp.app) : undefined;
  const [counts, products, rows] = await Promise.all([
    countAppsByType(merchant.id),
    listProducts(merchant.id),
    open ? listApps(merchant.id, open.id) : Promise.resolve([]),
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
  const message = `Olá, equipe Zedy!

Somos da ${merchant.brand_name}, loja que usa o Athenys Pay como gateway de pagamentos Pix. Gostaríamos de ter o Athenys Pay disponível como gateway nativo no painel da Zedy, assim como vocês já oferecem outros gateways.

A API do Athenys Pay já está pronta para integração:
• Autenticação por chave secreta (Authorization: Bearer sk_...)
• Criar cobrança Pix: POST ${base}/api/v1/payments (retorna QR Code e Pix copia e cola)
• Consultar cobrança: GET ${base}/api/v1/payments/{id}
• Estorno: POST ${base}/api/v1/payments/{id}/refund
• Webhooks no mesmo formato da Cakto ({ secret, event, data }), com os eventos pix_gerado, purchase_approved, pix_expirado e refund, assinados com HMAC SHA-256
• Produtos e links de pagamento: GET ${base}/api/v1/products e ${base}/api/v1/payment-links
• Especificação OpenAPI: ${base}/api/v1/openapi.json

Do lado do lojista, a configuração seria colar a chave secreta da API no painel da Zedy. Podemos ajudar com testes no ambiente de vocês.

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
              {open.description}{' '}
              {open.url
                ? 'Cole a URL de webhook que o app fornece. A Athenys envia cada venda no mesmo formato da Cakto.'
                : 'A Athenys envia cada venda direto para a API do app, com as credenciais abaixo.'}
            </p>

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
        <div className="card" style={{ marginTop: 12 }}>
          <h2>Plataformas</h2>
          {PLATFORMS.map((p) => (
            <div className="list-item" key={p.name} style={{ alignItems: 'flex-start' }}>
              <div style={{ minWidth: 0 }}>
                <strong>{p.name}</strong>{' '}
                <span className={`badge ${p.status === 'ready' ? 'badge-success' : 'badge-warn'}`}>{p.status === 'ready' ? 'Ativo' : 'Depende da plataforma'}</span>
                <div className="small muted" style={{ marginTop: 4 }}>{p.text}</div>
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-2" style={{ marginTop: 16 }}>
          <div className="card">
            <h2>Mensagem para a Zedy</h2>
            <p className="small muted">Pronta para copiar e enviar por e-mail ou WhatsApp.</p>
            <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12.5 }}>{message}</pre>
            <CopyButton text={message} label="Copiar mensagem" className="btn btn-primary" />
          </div>
          <div className="card">
            <h2>O que a plataforma precisa</h2>
            <ol className="small" style={{ paddingLeft: 18, lineHeight: 1.7 }}>
              <li>Uma chave secreta da sua conta, criada em <Link href="/dashboard/api-keys">Chaves de API</Link>.</li>
              <li>Um endpoint de webhook da plataforma, cadastrado em <Link href="/dashboard/webhooks">Webhooks</Link>, para saber quando o Pix foi pago.</li>
              <li>A <Link href="/dashboard/docs">Documentação da API</Link> ou a especificação OpenAPI:</li>
            </ol>
            <div className="row">
              <code className="small mono" style={{ wordBreak: 'break-all' }}>{base}/api/v1/openapi.json</code>
              <CopyButton text={`${base}/api/v1/openapi.json`} label="Copiar" />
            </div>
          </div>
        </div>
      </details>
    </>
  );
}
