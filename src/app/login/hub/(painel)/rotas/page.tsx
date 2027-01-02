import Form from 'next/form';
import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';
import { HUB } from '@/lib/domain/hub';
import { acquirerHealth, newAccountsGetRoutes, routesByMerchant, type AccountRoutes } from '@/lib/domain/pix-route';
import { HubAcquirers } from '@/components/hub-acquirers';
import { RouteForm } from '@/components/hub-routes';
import { SubmitButton } from '@/components/client-ui';
import { ADMIN_STATUS_LABELS, Empty, Flash, PageHead } from '@/components/ui';
import type { MerchantRow } from '@/lib/types';
import { newAccountsAction, setMerchantRoutesAction } from '../../actions';

export const dynamic = 'force-dynamic';

export default async function HubRoutes({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string; q?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const q = (sp.q ?? '').trim().slice(0, 80);
  const [list, { options, accounts }, openToAll] = await Promise.all([acquirerHealth(), routesByMerchant(q), newAccountsGetRoutes()]);
  const nameOf = (p: string) => options.find((o) => o.provider === p)?.name ?? p;
  const path = (a: AccountRoutes) => {
    const reserve = a.next.filter((p) => !a.test.includes(p));
    return `${a.test.length ? `Teste A/B entre ${a.test.map(nameOf).join(' e ')}` : `Pix saindo pela ${nameOf(a.using)}`}${reserve.length ? `, reserva: ${reserve.map(nameOf).join(', ')}` : ''}`;
  };
  const blocked = accounts.filter((a) => !a.using).length;

  return (
    <>
      <PageHead title="Rotas" description="Escolha por quais adquirentes cada conta pode vender. Vale na próxima cobrança." />
      <Flash ok={sp.ok} erro={sp.erro} />
      <div className="hub-line">
        <span><b>Conta nova: {openToAll ? 'já começa com todas as rotas' : 'começa sem rota'}</b><small>{openToAll ? 'O seller gera Pix assim que cria a conta.' : 'O seller só gera Pix depois que vocês liberarem uma rota, na aprovação ou aqui.'}</small></span>
        <form action={newAccountsAction}><input type="hidden" name="on" value={openToAll ? '0' : '1'} /><SubmitButton className="btn-sm" pendingLabel="Salvando…">{openToAll ? 'Começar sem rota' : 'Começar com todas'}</SubmitButton></form>
      </div>

      <section className="hub-sec">
        <h2>Rotas de cada conta</h2>
        <Form key={q} action={`${HUB}/rotas`} className="hub-find"><input type="search" name="q" defaultValue={q} placeholder="Buscar loja ou e-mail" aria-label="Buscar loja ou e-mail" maxLength={80} /><button className="btn btn-sm" type="submit">Buscar</button></Form>
        {blocked && options.length ? <p className="kr-warn">{blocked === 1 ? '1 conta está sem Pix.' : `${blocked} contas estão sem Pix.`} Elas aparecem primeiro.</p> : null}
        {!options.length ? <Empty>Nenhuma adquirente configurada.</Empty> : accounts.length ? accounts.map((a) => (
          <div className="rt-row" key={a.id}>
            <span><Link href={`${HUB}/sellers/${a.id}`}><b>{a.name}</b></Link><small>{ADMIN_STATUS_LABELS[a.status as MerchantRow['status']]}{a.using ? ` · ${path(a)}` : ''}</small></span>
            <RouteForm action={setMerchantRoutesAction} id={a.id} name={a.name} options={options} routes={a} />
          </div>
        )) : <Empty>{q ? 'Nenhum seller encontrado.' : 'Nenhum seller ainda.'}</Empty>}
      </section>

      <section className="hub-sec rt-all">
        <h2>Para todas as contas</h2>
        <p className="small">Desligar tira a adquirente de todos na hora. Quem usava passa para a próxima rota liberada para ele.</p>
        <HubAcquirers list={list} from="rotas" />
      </section>
    </>
  );
}
