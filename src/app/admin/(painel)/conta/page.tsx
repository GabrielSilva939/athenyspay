import { requireAdmin } from '@/lib/auth';
import { getUserAccount } from '@/lib/domain/account';
import { isRootAdmin } from '@/lib/domain/admins';
import { Flash, PageHead } from '@/components/ui';
import { PasswordForm } from '@/components/password-form';
import { formatDateTime } from '@/lib/util';
import { updateDisplayNameAction } from '@/app/actions/account';

export const dynamic = 'force-dynamic';

export default async function AdminAccountPage({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const session = await requireAdmin();
  const sp = await searchParams;
  const [account, root] = await Promise.all([getUserAccount(session.id), isRootAdmin(session.id)]);

  return (
    <>
      <PageHead title="Minha conta" description="Seus dados de acesso e a sua senha." />
      <Flash ok={sp.ok} erro={sp.erro} />
      <div className="grid grid-2">
        <div className="card">
          <h2>Dados da conta</h2>
          <div className="list-item"><span className="small muted">E-mail de acesso</span><span>{account?.email}</span></div>
          <div className="list-item"><span className="small muted">Tipo</span><span>{root ? 'Administrador principal' : 'Administrador'}</span></div>
          <div className="list-item"><span className="small muted">Conta criada em</span><span>{account ? formatDateTime(account.created_at) : '—'}</span></div>
          <form action={updateDisplayNameAction} className="stack" style={{ marginTop: 14 }}>
            <label>
              Como você quer ser chamado
              <input name="name" required minLength={2} maxLength={80} defaultValue={account?.name ?? ''} />
            </label>
            <div><button type="submit" className="btn-primary">Salvar nome</button></div>
          </form>
        </div>
        <div className="card">
          <h2>Alterar senha</h2>
          <PasswordForm area="admin" />
        </div>
      </div>
    </>
  );
}
