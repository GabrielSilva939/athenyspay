import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireMerchant } from '@/lib/auth';
import { canOperate } from '@/lib/domain/users';
import { MerchantBadge, PageHead } from '@/components/ui';

export const dynamic = 'force-dynamic';

export default async function EmAnalisePage() {
  const { merchant } = await requireMerchant();
  // Sem envio para análise, a página certa é o próprio cadastro.
  if (merchant.status === 'incomplete' || merchant.status === 'rejected') redirect('/dashboard/cadastro');

  const approved = merchant.status === 'approved';
  const suspended = merchant.status === 'suspended';

  return (
    <>
      <PageHead
        title={approved ? 'Cadastro aprovado' : suspended ? 'Conta suspensa' : 'Cadastro em análise'}
        description="Acompanhe a situação do seu cadastro."
        actions={<MerchantBadge status={merchant.status} seller />}
      />
      <div className="card" style={{ maxWidth: 720 }}>
        {approved ? (
          <>
            <h2>Sua conta está liberada</h2>
            <p>Você tem acesso total à Athenys Pay: pode criar cobranças, links de pagamento, chaves de API e fazer saques.</p>
          </>
        ) : suspended ? (
          <>
            <h2>Sua conta está suspensa</h2>
            <p><Link href="/dashboard/suporte?assunto=documentos">Fale com o suporte</Link> para entender o motivo e regularizar.</p>
          </>
        ) : (
          <>
            <h2>Recebemos seu cadastro</h2>
            <p>
              Seus dados e documentos estão com a equipe Athenys Pay para análise. Quando a análise terminar, o resultado aparece aqui e na Visão geral.
            </p>
            <p className="small muted">
              {canOperate(merchant) ? 'Enquanto isso, cobranças, links e produtos continuam funcionando. Só o saque espera a aprovação.' : 'Até a aprovação você pode navegar pelo painel, mas não pode criar cobranças, links de pagamento nem chaves de API, nem fazer saques.'}
            </p>
          </>
        )}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 16 }}>
          <Link className="btn-primary" href="/dashboard">Ir para o painel</Link>
          <Link className="btn-sm" href="/dashboard/cadastro">Ver andamento do cadastro</Link>
          {approved ? null : <Link className="btn-sm" href="/dashboard/suporte?assunto=documentos">Falar com o suporte</Link>}
        </div>
      </div>
    </>
  );
}
