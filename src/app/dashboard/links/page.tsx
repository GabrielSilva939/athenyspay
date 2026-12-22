import Link from 'next/link';
import { requireMerchant } from '@/lib/auth';
import { listPaymentLinks } from '@/lib/domain/links';
import { listOrderBumps } from '@/lib/domain/growth';
import { productLinkIds } from '@/lib/domain/products';
import { createLinkAction, toggleLinkAction } from '../actions';
import { Empty, Flash, Money, PageHead } from '@/components/ui';
import { CopyButton, SubmitButton } from '@/components/client-ui';
import { appUrl, formatDateTime } from '@/lib/util';
import { canOperate } from '@/lib/domain/users';

export const dynamic = 'force-dynamic';

export default async function LinksPage({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string; novo?: string }> }) {
  const { merchant } = await requireMerchant();
  const sp = await searchParams;
  const links = await listPaymentLinks(merchant.id);
  const bumpsByLink = Object.fromEntries(await Promise.all(links.map(async (l) => [l.id, await listOrderBumps(l.id)] as const)));
  const productLinks = await productLinkIds(merchant.id);
  const base = appUrl();
  const novo = sp.novo ? links.find((l) => l.id === sp.novo) : undefined;

  return (
    <>
      <PageHead title="Links de pagamento" description="Cobranças de preço fixo com checkout próprio. Para vender com entrega, estoque ou acesso digital, use a aba Produtos." />
      <Flash ok={sp.ok} erro={sp.erro} />

      <div className="grid grid-2">
        <div className="card">
          <h2>Novo link</h2>
          <form action={createLinkAction}>
            <label>
              Nome do produto
              <input name="name" required minLength={2} maxLength={100} placeholder="Curso online" />
            </label>
            <label>
              Descrição (opcional)
              <textarea name="description" maxLength={300} placeholder="Acesso vitalício ao conteúdo" />
            </label>
            <label>
              Preço (R$)
              <input name="amount" required inputMode="decimal" placeholder="297,00" />
            </label>
            <SubmitButton disabled={!canOperate(merchant)}>Criar link</SubmitButton>
            {!canOperate(merchant) ? <p className="small" style={{ marginTop: 10 }}>Disponível após a aprovação do cadastro.</p> : null}
          </form>
          {novo ? (
            <div className="alert-ok link-created" role="status" style={{ marginTop: 16 }}>
              <strong>Link criado: {novo.name} · <Money cents={novo.amount_cents} /></strong>
              <div className="small mono" style={{ wordBreak: 'break-all', margin: '6px 0 10px' }}>{`${base}/l/${novo.id}`}</div>
              <div className="row">
                <CopyButton text={`${base}/l/${novo.id}`} label="Copiar link" className="btn btn-sm btn-primary" />
                <Link className="btn btn-sm" href={`/l/${novo.id}`} target="_blank">Abrir checkout</Link>
                <Link className="btn btn-sm" href={`/dashboard/checkout/${novo.id}`}>Editar checkout</Link>
              </div>
            </div>
          ) : null}
        </div>

        <div className="card">
          <h2>Seus links</h2>
          {links.length === 0 ? (
            <Empty>Nenhum link criado ainda.</Empty>
          ) : (
            links.map((l) => {
              const url = `${base}/l/${l.id}`;
              return (
                <div className="list-item" key={l.id} style={{ alignItems: 'flex-start' }}>
                  <div style={{ minWidth: 0 }}>
                    <strong>{l.name}</strong> {productLinks.has(l.id) ? <span className="badge badge-orange">Produto</span> : null} {l.active ? null : <span className="badge">Desativado</span>}
                    <div className="small muted">{bumpsByLink[l.id]?.length ? `${bumpsByLink[l.id].length} order bump(s)` : ''}</div>
                    <div className="small muted">
                      <Money cents={l.amount_cents} /> · criado em {formatDateTime(l.created_at)}
                    </div>
                    <div className="small mono" style={{ wordBreak: 'break-all', marginTop: 4 }}>
                      <Link href={`/l/${l.id}`}>{url}</Link>
                    </div>
                    <div className="row" style={{ marginTop: 8 }}>
                      <Link className="btn btn-sm btn-primary" href={`/dashboard/checkout/${l.id}`}>Editar checkout</Link>
                      <CopyButton text={url} label="Copiar link" />
                      <form action={toggleLinkAction}>
                        <input type="hidden" name="id" value={l.id} />
                        <input type="hidden" name="active" value={l.active ? '1' : '0'} />
                        <button className="btn-sm" type="submit">{l.active ? 'Desativar' : 'Ativar'}</button>
                      </form>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </>
  );
}
