import Link from 'next/link';
import { requireMerchant } from '@/lib/auth';
import { listLinkSummaries, repeatedLinks, type LinkSummary } from '@/lib/domain/links';
import { deactivateRepeatedLinksAction, toggleLinkAction } from '../actions';
import { Flash, Money, PageHead } from '@/components/ui';
import { CopyButton, SubmitButton } from '@/components/client-ui';
import { LinkMenu, NewLinkButton } from '@/components/link-tools';
import { appUrl, formatDateTime } from '@/lib/util';
import { canOperate } from '@/lib/domain/users';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Links de pagamento' };

const PAGE = 20;
const TABS = [
  { id: 'ativos', label: 'Ativos', test: (l: LinkSummary) => !l.product_id && !!l.active },
  { id: 'desativados', label: 'Desativados', test: (l: LinkSummary) => !l.product_id && !l.active },
  { id: 'produtos', label: 'De produtos', test: (l: LinkSummary) => !!l.product_id },
] as const;
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

type Search = { ok?: string; erro?: string; novo?: string; aba?: string; q?: string; p?: string };

export default async function LinksPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { merchant } = await requireMerchant();
  const sp = await searchParams;
  const all = await listLinkSummaries(merchant.id);
  const base = appUrl();
  const tab = TABS.find((t) => t.id === sp.aba) ?? TABS[0];
  const q = (sp.q ?? '').trim().slice(0, 60);
  const found = all.filter((l) => tab.test(l) && (!q || plain(l.name).includes(plain(q))));
  const pages = Math.max(1, Math.ceil(found.length / PAGE));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(sp.p)) || 1));
  const rows = found.slice((page - 1) * PAGE, page * PAGE);
  const created = sp.novo ? all.find((l) => l.id === sp.novo) : undefined;
  const repeated = tab.id === 'ativos' ? repeatedLinks(all).length : 0;
  const href = (p: Partial<{ aba: string; q: string; p: number }>) => {
    const s = new URLSearchParams();
    const aba = p.aba ?? tab.id;
    if (aba !== 'ativos') s.set('aba', aba);
    if (p.q ?? q) s.set('q', p.q ?? q);
    if (p.p && p.p > 1) s.set('p', String(p.p));
    return `/dashboard/links${s.size ? `?${s}` : ''}`;
  };

  return (
    <>
      <PageHead title="Links de pagamento" description="Crie um link, envie ao cliente e receba por Pix." actions={<NewLinkButton key={created?.id ?? 'novo'} canCreate={canOperate(merchant)} />} />
      <Flash ok={sp.ok} erro={sp.erro} />

      {created ? (
        <div className="lk-created" role="status">
          <div>
            <strong>Link criado: {created.name}</strong>
            <code>{`${base}/l/${created.id}`}</code>
          </div>
          <div className="row">
            <CopyButton text={`${base}/l/${created.id}`} label="Copiar link" className="btn btn-primary" />
            <Link className="btn" href={`/dashboard/checkout/${created.id}`}>Editar checkout</Link>
          </div>
        </div>
      ) : null}

      <div className="lk-bar">
        <nav className="ed-chips" aria-label="Filtrar links">
          {TABS.map((t) => (
            <Link key={t.id} href={href({ aba: t.id })} className={t.id === tab.id ? 'on' : ''} aria-current={t.id === tab.id ? 'page' : undefined}>
              {t.label} <em>{all.filter(t.test).length}</em>
            </Link>
          ))}
        </nav>
        <form method="get" className="lk-search">
          {tab.id !== 'ativos' ? <input type="hidden" name="aba" value={tab.id} /> : null}
          <input type="search" name="q" defaultValue={q} placeholder="Buscar pelo nome" aria-label="Buscar links pelo nome" />
        </form>
      </div>

      {repeated ? (
        <form action={deactivateRepeatedLinksAction} className="lk-tip">
          <span>{repeated === 1 ? 'Há 1 link repetido' : `Há ${repeated} links repetidos`}, com o mesmo nome e preço, sem nenhuma cobrança. Os desativados param de abrir para o cliente, e você pode ativar de novo.</span>
          <SubmitButton className="btn btn-sm" pendingLabel="Desativando…">{repeated === 1 ? 'Desativar o repetido' : 'Desativar os repetidos'}</SubmitButton>
        </form>
      ) : null}

      {rows.length === 0 ? (
        <div className="pl-empty">
          <strong>{q ? `Nenhum link com “${q}”.` : tab.id === 'ativos' ? 'Você não tem links ativos.' : tab.id === 'desativados' ? 'Nenhum link desativado.' : 'Nenhum produto com link ainda.'}</strong>
          {!q && tab.id === 'ativos' ? <p className="small muted">Clique em “Novo link”, dê um nome e um preço, e o checkout já fica no ar.</p> : null}
        </div>
      ) : (
        <div className="lk-list">
          <div className="lk-row lk-th" aria-hidden="true"><span>Nome</span><span>Preço</span><span>Vendas</span><span>Status</span><span /></div>
          {rows.map((l) => (
            <div className={`lk-row${created?.id === l.id ? ' is-new' : ''}`} key={l.id}>
              <div className="lk-name">
                <Link href={`/dashboard/checkout/${l.id}`}>{l.name}</Link>
                <small>Criado em {formatDateTime(l.created_at)}{l.bump_count ? ` · ${l.bump_count} order bump${l.bump_count > 1 ? 's' : ''}` : ''}</small>
              </div>
              <div className="lk-price"><Money cents={l.amount_cents} /></div>
              <div className="lk-sales">{l.paid_count}<span> {l.paid_count === 1 ? 'venda' : 'vendas'}</span></div>
              <div className="lk-status">
                {l.product_id ? (
                  <span className={`badge ${l.active ? 'badge-success' : ''}`}>{l.active ? 'Ativo' : 'Desativado'}</span>
                ) : (
                  <form action={toggleLinkAction}>
                    <input type="hidden" name="id" value={l.id} />
                    <input type="hidden" name="active" value={l.active ? '1' : '0'} />
                    <input type="hidden" name="aba" value={tab.id} />
                    <input type="hidden" name="q" value={q} />
                    <button type="submit" className={`pd-switch${l.active ? ' on' : ''}`} aria-pressed={!!l.active} title={l.active ? 'Desativar' : 'Ativar'}><i aria-hidden="true" />{l.active ? 'Ativo' : 'Desativado'}</button>
                  </form>
                )}
              </div>
              <div className="lk-actions">
                {l.active ? <CopyButton text={`${base}/l/${l.id}`} label="Copiar link" /> : null}
                <Link className="btn btn-sm" href={`/dashboard/checkout/${l.id}`}>Editar checkout</Link>
                {l.product_id ? (
                  <Link className="btn btn-sm" href={`/dashboard/produtos/${l.product_id}`}>Ver produto</Link>
                ) : (
                  <LinkMenu id={l.id} name={l.name} active={!!l.active} canDelete={l.payment_count === 0} aba={tab.id} q={q} />
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {pages > 1 ? (
        <nav className="lk-pages" aria-label="Páginas">
          {page > 1 ? <Link className="btn btn-sm" href={href({ p: page - 1 })}>← Anterior</Link> : <span />}
          <span className="small muted">Página {page} de {pages}</span>
          {page < pages ? <Link className="btn btn-sm" href={href({ p: page + 1 })}>Próxima →</Link> : <span />}
        </nav>
      ) : null}
    </>
  );
}
