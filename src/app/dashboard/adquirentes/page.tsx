import Link from 'next/link';
import { AbBoard, AbStart, AcquirerOrder } from '@/components/acquirer-picker';
import { PageHead } from '@/components/ui';
import { requireMerchant } from '@/lib/auth';
import { currentAbTest } from '@/lib/domain/pix-ab';
import { listPixRoutes, recentSwaps } from '@/lib/domain/pix-route';
import { resolveTerms } from '@/lib/domain/terms';
import { hasPermission } from '@/lib/permissions';
import { formatBRL } from '@/lib/util';
import { endAbAction, saveOrderAction, startAbAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function AcquirersPage() {
  const { merchant, role } = await requireMerchant();
  const [{ routes, current, auto }, terms, swaps, test] = await Promise.all([
    listPixRoutes(merchant.id),
    resolveTerms(merchant.id, 'pix'),
    recentSwaps(merchant.id),
    currentAbTest(merchant.id),
  ]);
  const canEdit = hasPermission(role, 'settings.manage');
  const live = routes.filter((r) => r.on);

  return (
    <>
      <PageHead title="Adquirentes" description="A primeira da lista recebe as vendas. Se ela recusar, a próxima entra na hora, sem o comprador perceber." />
      {current ? (
        <div className="aq">
          {test ? (
            <AbBoard test={test} since={new Date(test.startedAt).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', ' às')} reserve={live.filter((r) => !test.sides.some((x) => x.id === r.id)).map((r) => r.label)} canEdit={canEdit} end={endAbAction} />
          ) : (
            <>
              <AcquirerOrder
                routes={routes}
                auto={auto}
                fee={`${(terms.feeBps / 100).toFixed(2).replace('.', ',')}% + ${formatBRL(terms.fixedFeeCents)}`}
                swaps={swaps}
                canEdit={canEdit}
                save={saveOrderAction}
              />
              {live.length > 1 ? <AbStart routes={routes} canEdit={canEdit} begin={startAbAction} /> : null}
            </>
          )}
        </div>
      ) : (
        <p className="muted">{routes.length ? 'As adquirentes da sua conta estão em manutenção. O Pix volta assim que ficarem prontas.' : 'Sua conta ainda não tem adquirente liberada. A equipe da Athenys libera na aprovação do cadastro.'}</p>
      )}
      <p className="small muted" style={{ marginTop: 14 }}>Dúvida sobre rotas ou taxas? <Link href="/dashboard/suporte?assunto=rotas">Fale com o suporte</Link>.</p>
    </>
  );
}
