import { ConsumeSecret } from '@/components/consume-secret';
import { requireMerchant, listApiKeys, readOneTimeSecret } from '@/lib/auth';
import { createApiKeyAction, revokeApiKeyAction } from '../actions';
import { CopyButton } from '@/components/client-ui';
import { Empty, Flash, PageHead } from '@/components/ui';
import { formatDateTime } from '@/lib/util';
import { canOperate } from '@/lib/domain/users';
import { API_RESOURCES, scopeLabel } from '@/lib/api-scopes';
import Link from 'next/link';

export const dynamic = 'force-dynamic';

export default async function ApiKeysPage({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const { merchant } = await requireMerchant();
  const sp = await searchParams;
  const keys = await listApiKeys(merchant.id);
  const revealed = await readOneTimeSecret('api_key');

  return (
    <>
      <PageHead title="Athenys API" description="Crie chaves com escopos de leitura e escrita por recurso. Envie a chave no cabeçalho Authorization: Bearer <chave>, sempre do seu servidor." />
      <div className="api-cards">
        <div>
          <h3>Documentação</h3>
          <p className="small muted" style={{ margin: 0 }}>Todos os endpoints, exemplos e o formato dos webhooks. <Link href="/dashboard/docs">Abrir documentação</Link></p>
        </div>
        <div>
          <h3>Webhooks</h3>
          <p className="small muted" style={{ margin: 0 }}>Receba vendas, Pix gerado, Pix expirado e reembolsos no formato da Cakto. <Link href="/dashboard/webhooks">Configurar webhooks</Link></p>
        </div>
      </div>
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
              Nome
              <input name="label" maxLength={60} placeholder="Digite um nome para sua chave de API" />
            </label>
            <div className="small muted">Selecionar escopo</div>
            <table className="api-scopes">
              <thead><tr><th>Recurso</th><th>Leitura</th><th>Escrita</th></tr></thead>
              <tbody>
                {API_RESOURCES.map((r) => (
                  <tr key={r.id}>
                    <td>{r.label}</td>
                    <td>{r.read ? <input type="checkbox" name="scope" value={`${r.id}:read`} defaultChecked aria-label={`${r.label}: leitura`} /> : '—'}</td>
                    <td>{r.write ? <input type="checkbox" name="scope" value={`${r.id}:write`} defaultChecked={r.id !== 'withdrawals'} aria-label={`${r.label}: escrita`} /> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="small muted">Escrita inclui leitura. Saques (solicitar) vêm desmarcados por segurança.</p>
            <button className="btn-primary" type="submit" disabled={!canOperate(merchant)}>Criar chave API</button>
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
                  <div className="small muted">
                    Escopos: {k.scopes ? (JSON.parse(k.scopes) as string[]).map(scopeLabel).join(', ') : 'acesso total (chave antiga)'}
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
