import Link from 'next/link';
import { AcquirerPicker } from '@/components/acquirer-picker';
import { PageHead } from '@/components/ui';
import { requireMerchant } from '@/lib/auth';
import { listPixRoutes } from '@/lib/domain/pix-route';
import { resolveTerms } from '@/lib/domain/terms';
import { hasPermission } from '@/lib/permissions';
import { formatBRL } from '@/lib/util';
import { chooseAcquirerAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function AcquirersPage() {
  const { merchant, role } = await requireMerchant();
  const [{ routes, current, paused }, terms] = await Promise.all([listPixRoutes(merchant.id), resolveTerms(merchant.id, 'pix')]);

  return (
    <>
      <PageHead title="Adquirentes" description="Compare a conversão e escolha por onde passa o seu Pix." />
      {current ? (
        <AcquirerPicker
          routes={routes}
          current={current}
          paused={paused}
          fee={`${(terms.feeBps / 100).toFixed(2).replace('.', ',')}% + ${formatBRL(terms.fixedFeeCents)}`}
          canEdit={hasPermission(role, 'settings.manage')}
          choose={chooseAcquirerAction}
        />
      ) : (
        <p className="muted">Nenhuma adquirente está ligada na plataforma neste momento.</p>
      )}
      <p className="small muted" style={{ marginTop: 14 }}>Dúvida sobre rotas ou taxas? <Link href="/dashboard/suporte?assunto=rotas">Fale com o suporte</Link>.</p>
    </>
  );
}
