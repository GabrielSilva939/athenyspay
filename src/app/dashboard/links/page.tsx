import Link from 'next/link';
import { requireMerchant } from '@/lib/auth';
import { listPaymentLinks } from '@/lib/domain/links';
import { listOrderBumps } from '@/lib/domain/growth';
import { createBumpAction, removeBumpAction, saveCheckoutAction } from '../growth-actions';
import { listCheckoutSettings } from '@/lib/domain/checkout';
import { createLinkAction, toggleLinkAction } from '../actions';
import { Empty, Flash, Money, PageHead } from '@/components/ui';
import { CopyButton } from '@/components/client-ui';
import { appUrl, formatDateTime } from '@/lib/util';

export const dynamic = 'force-dynamic';

export default async function LinksPage({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const { merchant } = await requireMerchant();
  const sp = await searchParams;
  const links = await listPaymentLinks(merchant.id);
  const bumpsByLink = Object.fromEntries(await Promise.all(links.map(async (l) => [l.id, await listOrderBumps(l.id)] as const)));
  const checkoutByLink = await listCheckoutSettings(merchant.id);
  const base = appUrl();

  return (
    <>
      <PageHead title="Links de pagamento" description="Produtos com preço fixo e página de checkout própria. Ideal para compartilhar no WhatsApp, redes sociais e e-mail." />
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
            <button className="btn-primary" type="submit" disabled={merchant.status !== 'approved'}>
              Criar link
            </button>
            {merchant.status !== 'approved' ? <p className="small" style={{ marginTop: 10 }}>Disponível após a aprovação do cadastro.</p> : null}
          </form>
        </div>

        <div className="card">
          <h2>Seus links</h2>
          {links.length === 0 ? (
            <Empty>Nenhum link criado ainda.</Empty>
          ) : (
            links.map((l) => {
              const url = `${base}/l/${l.id}`;
              const bumps = bumpsByLink[l.id] ?? [];
              return (
                <div className="list-item" key={l.id} style={{ alignItems: 'flex-start' }}>
                  <div style={{ minWidth: 0 }}>
                    <strong>{l.name}</strong> {l.active ? null : <span className="badge">Desativado</span>}
                    <div className="small muted">
                      <Money cents={l.amount_cents} /> · criado em {formatDateTime(l.created_at)}
                    </div>
                    <div className="small mono" style={{ wordBreak: 'break-all', marginTop: 4 }}>
                      <Link href={`/l/${l.id}`}>{url}</Link>
                    </div>
                    <div className="row" style={{ marginTop: 8 }}>
                      <CopyButton text={url} label="Copiar link" />
                      <form action={toggleLinkAction}>
                        <input type="hidden" name="id" value={l.id} />
                        <input type="hidden" name="active" value={l.active ? '1' : '0'} />
                        <button className="btn-sm" type="submit">{l.active ? 'Desativar' : 'Ativar'}</button>
                      </form>
                    </div>
                    <details className="bump-details">
                      <summary>Order bump ({bumps.length})</summary>
                      {bumps.map((b) => (
                        <div className="list-item" key={b.id}>
                          <div style={{ minWidth: 0 }}>
                            <strong>{b.title}</strong> <span className="small muted"><Money cents={b.amount_cents} /></span>
                          </div>
                          <form action={removeBumpAction}>
                            <input type="hidden" name="id" value={b.id} />
                            <button className="btn-sm btn-danger" type="submit">Remover</button>
                          </form>
                        </div>
                      ))}
                      <form action={createBumpAction} className="stack" style={{ marginTop: 10 }}>
                        <input type="hidden" name="linkId" value={l.id} />
                        <label>Título da oferta<input name="title" required minLength={2} maxLength={80} placeholder="Garantia estendida" /></label>
                        <label>Descrição (opcional)<input name="description" maxLength={240} /></label>
                        <label>Valor adicional (R$)<input name="amount" required inputMode="decimal" placeholder="19,90" /></label>
                        <button className="btn-sm" type="submit" disabled={merchant.status !== 'approved'}>Adicionar oferta</button>
                      </form>
                    </details>
                    <details className="bump-details">
                      <summary>Checkout personalizado</summary>
                      <form action={saveCheckoutAction} className="stack" style={{ marginTop: 10 }}>
                        <input type="hidden" name="linkId" value={l.id} />
                        <label>Título na página de pagamento<input name="headline" maxLength={80} defaultValue={checkoutByLink[l.id]?.headline ?? ''} placeholder={l.name} /></label>
                        <label>Mensagem de apoio<input name="message" maxLength={240} defaultValue={checkoutByLink[l.id]?.message ?? ''} placeholder="Acesso liberado logo após o pagamento." /></label>
                        <label>Mensagem após o pagamento<input name="successMessage" maxLength={240} defaultValue={checkoutByLink[l.id]?.success_message ?? ''} placeholder="Obrigado! Verifique seu e-mail." /></label>
                        <label>Cor de destaque (opcional)
                          <input name="accentColor" pattern="#[0-9a-fA-F]{6}" placeholder="#ff7a00" defaultValue={checkoutByLink[l.id]?.accent_color ?? ''} />
                        </label>
                        <button className="btn-sm" type="submit" disabled={merchant.status !== 'approved'}>Salvar checkout</button>
                      </form>
                    </details>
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
