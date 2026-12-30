import { Fragment } from 'react';
import { requireAdmin, readOneTimeSecret } from '@/lib/auth';
import { allowedAdminIds, isRootAdmin, listAdmins, MAX_ADMINS } from '@/lib/domain/admins';
import { ConsumeSecret } from '@/components/consume-secret';
import { Empty, Flash, PageHead } from '@/components/ui';
import { formatDateTime } from '@/lib/util';
import { createAdminAction, deleteAdminAction, setRestrictedAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function EquipePage({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const session = await requireAdmin();
  const sp = await searchParams;
  const root = await isRootAdmin(session.id);
  const admins = root ? await listAdmins() : [];
  const allowed = root ? await allowedAdminIds() : [];
  const issued = root ? await readOneTimeSecret('admin_password') : null;
  const [issuedEmail, issuedPassword] = issued ? issued.split('|') : [null, null];

  return (
    <>
      <PageHead title="Quem tem acesso" description={`Só ${MAX_ADMINS} pessoas entram neste painel.`} />
      <Flash ok={sp.ok} erro={sp.erro} />

      {!root ? (
        <div className="card">
          <p>Somente o administrador principal gerencia a equipe. Você troca a sua senha em <a href="/login/hub/conta">Minha conta</a>.</p>
        </div>
      ) : (
        <>
          {issuedPassword ? (
            <div className="card" style={{ marginBottom: 18 }}>
              <ConsumeSecret />
              <h2>Senha gerada para {issuedEmail}</h2>
              <p className="small muted">Copie agora e envie por um canal seguro. Esta tela só mostra a senha uma vez.</p>
              <code style={{ fontSize: 18, letterSpacing: 1, userSelect: 'all' }}>{issuedPassword}</code>
            </div>
          ) : null}

          <div className="grid grid-2">
            <div className="card">
              <h2>Dar acesso a alguém</h2>
              {allowed.length >= MAX_ADMINS ? <p>As {MAX_ADMINS} vagas estão ocupadas. Para trocar alguém, restrinja ou exclua a conta da pessoa primeiro.</p> : (
              <form action={createAdminAction} className="stack">
                <label>
                  Nome
                  <input name="name" required minLength={2} maxLength={80} />
                </label>
                <label>
                  E-mail
                  <input name="email" type="email" required autoComplete="off" />
                </label>
                <label>
                  Código do seu celular
                  <input name="code" required autoComplete="one-time-code" maxLength={14} />
                </label>
                <div><button type="submit" className="btn-primary">Criar conta e gerar senha</button></div>
              </form>
              )}
            </div>

            <div className="card">
              <h2>Pessoas</h2>
              {admins.length === 0 ? <Empty>Nenhuma conta administrativa.</Empty> : null}
              {admins.map((a) => {
                const isSelf = a.id === session.id;
                const status = a.is_root ? 'Principal' : a.restricted ? 'Restrita' : allowed.includes(a.id) ? 'Tem acesso' : 'Sem vaga';
                return (
                  <Fragment key={a.id}>
                  <div className="list-item" style={{ alignItems: 'center' }}>
                    <div>
                      <strong>{a.name}</strong> {isSelf ? <span className="small muted">(você)</span> : null}
                      <div className="small muted">{a.email} · {formatDateTime(a.created_at)}</div>
                    </div>
                    <div className="right" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <span className={`badge ${a.restricted ? 'badge-danger' : a.is_root ? 'badge-success' : ''}`}>{status}</span>
                    </div>
                  </div>
                  {!isSelf && !a.is_root ? (
                    <details className="hub-more">
                      <summary>Mudar o acesso de {a.name}</summary>
                      <form className="stack">
                        <input type="hidden" name="id" value={a.id} />
                        <input type="hidden" name="restricted" value={a.restricted ? '0' : '1'} />
                        <label>Código do seu celular<input name="code" required autoComplete="one-time-code" maxLength={14} /></label>
                        <div className="row">
                          <button type="submit" className="btn-sm" formAction={setRestrictedAction}>{a.restricted ? 'Liberar acesso' : 'Restringir'}</button>
                          <button type="submit" className="btn-sm btn-danger" formAction={deleteAdminAction}>Excluir conta</button>
                        </div>
                      </form>
                    </details>
                  ) : null}
                  </Fragment>
                );
              })}
            </div>
          </div>
        </>
      )}
    </>
  );
}
