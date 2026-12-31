import Link from 'next/link';
import { Fragment } from 'react';
import { requireAdmin, readOneTimeSecret } from '@/lib/auth';
import { allowedAdminIds, isRootAdmin, listAdmins, MAX_ADMINS } from '@/lib/domain/admins';
import { INVITE_HOURS } from '@/lib/domain/hub-invite';
import { SubmitButton } from '@/components/client-ui';
import { HubLink } from '@/components/hub-link';
import { Empty, Flash, PageHead } from '@/components/ui';
import { formatDateTime } from '@/lib/util';
import { createInviteAction, deleteAdminAction, setRestrictedAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function EquipePage({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const session = await requireAdmin();
  const sp = await searchParams;
  const root = await isRootAdmin(session.id);
  const [admins, allowed, link] = root ? await Promise.all([listAdmins(), allowedAdminIds(), readOneTimeSecret('hub_invite')]) : [[], [], null];
  const second = admins.find((a) => !a.is_root && allowed.includes(a.id));

  return (
    <>
      <PageHead title="Quem tem acesso" description={`Só ${MAX_ADMINS} pessoas entram neste painel.`} />
      <Flash ok={sp.ok} erro={sp.erro} />

      {!root ? (
        <div className="card">
          <p>Somente o administrador principal gerencia a equipe. Você troca a sua senha em <Link href="/login/hub/conta">Minha conta</Link>.</p>
        </div>
      ) : (
        <>
          {link ? (
            <HubLink link={link} title="Mande este link para a pessoa">
              <p>Ela cria a própria senha e já entra. Depois entra só com e-mail e senha. Vale {INVITE_HOURS} horas, serve uma vez e só aparece agora.</p>
            </HubLink>
          ) : null}

          <div className="grid grid-2">
            <div className="card">
              <h2>Convidar a segunda pessoa</h2>
              <p>Você gera um link e manda para ela. Ela mesma cria a senha e já entra.</p>
              {second ? <p className="small muted">Hoje a vaga é de {second.name} ({second.email}). Quando o link for usado, essa conta perde o acesso, a não ser que a pessoa use o mesmo e-mail.</p> : null}
              <form action={createInviteAction} className="stack">
                <label>
                  Código do seu celular
                  <input name="code" required autoComplete="one-time-code" maxLength={14} />
                </label>
                <div><SubmitButton className="btn-primary" pendingLabel="Gerando…">Gerar link de cadastro</SubmitButton></div>
              </form>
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
