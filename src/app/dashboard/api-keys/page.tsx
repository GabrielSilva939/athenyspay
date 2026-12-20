import { ConsumeSecret } from '@/components/consume-secret';
import { requireMerchant, listApiKeys, readOneTimeSecret } from '@/lib/auth';
import { createApiKeyAction, revokeApiKeyAction } from '../actions';
import { CopyButton } from '@/components/client-ui';
import { Empty, Flash, PageHead } from '@/components/ui';
import { formatDateTime } from '@/lib/util';
import { canOperate } from '@/lib/domain/users';

export const dynamic = 'force-dynamic';

export default async function ApiKeysPage({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const { merchant } = await requireMerchant();
  const sp = await searchParams;
  const keys = await listApiKeys(merchant.id);
  const revealed = await readOneTimeSecret('api_key');

  return (
    <>
      <PageHead title="Chaves de API" description="Use a chave no cabeçalho Authorization: Bearer <chave>. Mantenha-a apenas no servidor." />
      <Flash ok={sp.ok} erro={sp.erro} />

      {revealed ? (
        <div className="card" style={{ borderColor: 'var(--orange)', marginBottom: 16 }}>
          <h2>Sua nova chave secreta</h2>
          <p>Copie agora. Por segurança, ela não será exibida novamente nesta página.</p>
          <div className="code" style={{ color: 'var(--text)' }}>{revealed}</div>
          <div style={{ marginTop: 10 }}>
            <CopyButton text={revealed} label="Copiar chave" className="btn btn-primary btn-sm" />
          </div>
          <ConsumeSecret />
        </div>
      ) : null}

      <div className="grid grid-2">
        <div className="card">
          <h2>Criar chave</h2>
          <form action={createApiKeyAction}>
            <label>
              Nome de referência
              <input name="label" maxLength={60} placeholder="Loja online — produção" />
            </label>
            <button className="btn-primary" type="submit" disabled={!canOperate(merchant)}>Gerar chave secreta</button>
          </form>
          {!canOperate(merchant) ? <p className="small muted" style={{ marginTop: 10 }}>Disponível após a aprovação do cadastro.</p> : null}
        </div>

        <div className="card">
          <h2>Chaves ativas e revogadas</h2>
          {keys.length === 0 ? (
            <Empty>Nenhuma chave criada.</Empty>
          ) : (
            keys.map((k) => (
              <div className="list-item" key={k.id}>
                <div>
                  <strong>{k.label}</strong>
                  <div className="small mono muted">{k.prefix}••••••••</div>
                  <div className="small muted">
                    Criada em {formatDateTime(k.created_at)} · último uso: {formatDateTime(k.last_used_at)}
                  </div>
                </div>
                {k.revoked_at ? (
                  <span className="badge">Revogada</span>
                ) : (
                  <form action={revokeApiKeyAction}>
                    <input type="hidden" name="id" value={k.id} />
                    <button className="btn-sm btn-danger" type="submit">Revogar</button>
                  </form>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </>
  );
}
