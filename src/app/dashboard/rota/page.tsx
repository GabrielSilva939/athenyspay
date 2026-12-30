import { PixRouteForm } from '@/components/pix-route-form';
import { PageHead } from '@/components/ui';
import { requireMerchant } from '@/lib/auth';
import { listPixRoutes } from '@/lib/domain/pix-route';
import { resolveTerms } from '@/lib/domain/terms';
import { hasPermission } from '@/lib/permissions';
import { formatBRL } from '@/lib/util';
import { choosePixRouteAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function PixRoutePage() {
  const { merchant, role } = await requireMerchant();
  const [{ routes, current }, terms] = await Promise.all([listPixRoutes(merchant.id), resolveTerms(merchant.id, 'pix')]);

  return (
    <>
      <PageHead title="Rota do Pix" description="Escolha por onde passam as suas cobranças. Vale para os links, os produtos, as lojas conectadas e a API." />
      {current ? (
        <PixRouteForm
          routes={routes}
          current={current}
          fee={`${(terms.feeBps / 100).toFixed(2).replace('.', ',')}% + ${formatBRL(terms.fixedFeeCents)}`}
          canEdit={hasPermission(role, 'settings.manage')}
          choose={choosePixRouteAction}
        />
      ) : (
        <p className="muted">Nenhuma rota de Pix está ligada na plataforma neste momento.</p>
      )}
    </>
  );
}
