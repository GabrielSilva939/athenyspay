import { requireAdmin, readOneTimeSecret } from '@/lib/auth';
import { isRootAdmin, listAdmins } from '@/lib/domain/admins';
import { Empty, Flash, PageHead } from '@/components/ui';
import { formatDateTime } from '@/lib/util';
import { createAdminAction, deleteAdminAction, setRestrictedAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function EquipePage({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const session = await requireAdmin();
  const sp = await searchParams;
  const root = await isRootAdmin(session.id);
  const admins = root ? await listAdmins() : [];
  const issued = root ? await readOneTimeSecret('admin_password') : null;
  const [issuedEmail, issuedPassword] = issued ? issued.split('|') : [null, null];

  return (
    <>
      <PageHead title="Administradores" description="Contas da equipe Athenys Pay: criar, restringir e excluir." />
      <Flash ok={sp.ok} erro={sp.erro} />

      {!root ? (
        <div className="card">
          <p>Somente o administrador principal gerencia a equipe. Você pode trocar a sua senha em <a href="/admin/conta">Minha conta</a>.</p>
        </div>
      ) : (
        <>
          {issuedPassword ? (
            <div className="card" style={{ marginBottom: 18 }}>
              <h2>Senha gerada para {issuedEmail}</h2>
              <p className="small muted">Copie agora e envie por um canal seguro. Esta tela só mostra a senha uma vez.</p>
              <code style={{ fontSize: 18, letterSpacing: 1, userSelect: 'all' }}>{issuedPassword}</code>
            </div>
          ) : null}

          <div className="grid grid-2">
            <div className="card">
              <h2>Nova conta administrativa</h2>
              <form action={createAdminAction} className="stack">
                <label>
                  Nome
                  <input name="name" required minLength={2} maxLength={80} />
                </label>
                <label>
                  E-mail
                  <input name="email" type="email" required autoComplete="off" />
                </label>
                <div><button type="submit" className="btn-primary">Criar conta e gerar senha</button></div>
              </form>
            </div>

            <div className="card">
              <h2>Equipe</h2>
              {admins.length === 0 ? <Empty>Nenhuma conta administrativa.</Empty> : null}
              {admins.map((a) => {
                const isSelf = a.id === session.id;
                const status = a.is_root ? 'Principal' : a.restricted ? 'Restrita' : 'Ativa';
                return (
                  <div key={a.id} className="list-item" style={{ alignItems: 'center' }}>
                    <div>
                      <strong>{a.name}</strong> {isSelf ? <span className="small muted">(você)</span> : null}
                      <div className="small muted">{a.email} · {formatDateTime(a.created_at)}</div>
                    </div>
                    <div className="right" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <span className={`badge ${a.restricted ? 'badge-danger' : a.is_root ? 'badge-success' : ''}`}>{status}</span>
                      {!isSelf && !a.is_root ? (
                        <>
                          <form action={setRestrictedAction}>
                            <input type="hidden" name="id" value={a.id} />
                            <input type="hidden" name="restricted" value={a.restricted ? '0' : '1'} />
                            <button type="submit" className="btn-sm">{a.restricted ? 'Liberar' : 'Restringir'}</button>
                          </form>
                          <form action={deleteAdminAction}>
                            <input type="hidden" name="id" value={a.id} />
                            <button type="submit" className="btn-sm">Excluir</button>
                          </form>
                        </>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </>
  );
}
