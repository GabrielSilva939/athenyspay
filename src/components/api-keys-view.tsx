import type { ReactNode } from 'react';
import { CopyButton } from '@/components/client-ui';
import { Empty } from '@/components/ui';
import Link from 'next/link';

export type ApiKeyView = {
  id: string;
  label: string;
  prefix: string;
  created: string;
  lastUsed: string;
  scopes: string;
  revoked: boolean;
};

export type ApiResourceView = { id: string; label: string; read: boolean; write: boolean };

type Props = {
  flash: ReactNode;
  revealed: string | null;
  revealedSlot: ReactNode;
  resumoParaIA: string;
  keys: ApiKeyView[];
  canOperate: boolean;
  resources: readonly ApiResourceView[];
  createAction: (formData: FormData) => Promise<void>;
  revokeAction: (formData: FormData) => Promise<void>;
};

const Icon = {
  copy: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V5a2 2 0 0 1 2-2h10" />
    </svg>
  ),
  book: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M2 4h6a4 4 0 0 1 4 4v12a3 3 0 0 0-3-3H2z" />
      <path d="M22 4h-6a4 4 0 0 0-4 4v12a3 3 0 0 1 3-3h7z" />
    </svg>
  ),
  lock: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  ),
};

/** Página Athenys API: mesma estrutura do modelo aprovado (credenciais, chave, como utilizar). */
export function ApiKeysView(p: Props) {
  const active = p.keys.filter((k) => !k.revoked);
  const inactive = p.keys.filter((k) => k.revoked);

  return (
    <div className="api-page">
      <div className="api-head">
        <h1>Athenys API</h1>
        <h2>Credenciais de API</h2>
        <p>
          Utilize essas chaves para integrar aos seus checkouts. Envie a chave no header <code>Authorization</code>, sempre a partir do seu servidor.
        </p>
        <div className="api-head-actions">
          <CopyButton text={p.resumoParaIA} label="Copiar para IA" className="api-btn-outline" />
          <Link className="api-btn-outline btn-quiet" href="/docs" target="_blank">
            {Icon.book}
            <span>Documentação</span>
          </Link>
        </div>
      </div>

      {p.flash}
      {p.revealedSlot}

      <section className="api-card">
        <div className="api-notice">
          <strong>Mantenha essa chave em segredo!</strong> Ela permite acesso aos dados da sua empresa, vendas e clientes.
        </div>

        <div className="api-label">Chave de API</div>
        {active.length === 0 ? (
          <Empty>Nenhuma chave ativa.</Empty>
        ) : (
          active.map((k) => (
            <div className="api-key" key={k.id}>
              <div className="api-field">
                <span className="api-field-icon">{Icon.lock}</span>
                <span className="api-field-value">{k.prefix}••••••••••••••••••••••</span>
              </div>
              <div className="api-key-meta">
                <span>{k.label}</span>
                <span>Criada em {k.created} · último uso: {k.lastUsed}</span>
                <span>Escopos: {k.scopes}</span>
              </div>
              <form action={p.revokeAction}>
                <input type="hidden" name="id" value={k.id} />
                <button className="api-btn-danger" type="submit">Revogar</button>
              </form>
            </div>
          ))
        )}

        {inactive.length > 0 ? (
          <div className="api-hint">
            {inactive.length} chave(s) revogada(s): {inactive.map((k) => k.label).join(', ')}.
          </div>
        ) : null}

        <p className="api-hint">
          Ao clicar em Criar nova chave, a chave completa aparece uma única vez. As chaves antigas continuam valendo até você revogá-las.
        </p>

        <div className="api-divider" />

        <div className="api-actions-right">
          <details className="api-new">
            <summary className="api-btn-primary">Criar nova chave</summary>
            <form action={p.createAction} className="api-form">
              <label className="api-label">
                Nome
                <input name="label" maxLength={60} placeholder="Ex.: Minha página de vendas" />
              </label>
              <div className="api-label">Escopos</div>
              <table className="api-scopes">
                <thead>
                  <tr>
                    <th>Recurso</th>
                    <th>Leitura</th>
                    <th>Escrita</th>
                  </tr>
                </thead>
                <tbody>
                  {p.resources.map((r) => (
                    <tr key={r.id}>
                      <td>{r.label}</td>
                      <td>{r.read ? <input type="checkbox" name="scope" value={`${r.id}:read`} defaultChecked aria-label={`${r.label}: leitura`} /> : '—'}</td>
                      <td>{r.write ? <input type="checkbox" name="scope" value={`${r.id}:write`} defaultChecked={r.id !== 'withdrawals'} aria-label={`${r.label}: escrita`} /> : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="api-hint">Escrita inclui leitura. Saques (solicitar) vêm desmarcados por segurança.</p>
              <button className="api-btn-primary" type="submit" disabled={!p.canOperate}>Gerar chave</button>
              {!p.canOperate ? <p className="api-hint">Disponível após a aprovação do cadastro.</p> : null}
            </form>
          </details>
        </div>
      </section>

      <section className="api-card">
        <h3 className="api-card-title">Como utilizar</h3>
        <ol className="api-steps">
          <li>
            <span className="api-step-num">1</span>
            <div>
              <strong>Adicione o header</strong>
              <code className="api-chip">Authorization: Bearer sk_sua_chave_aqui</code>
            </div>
          </li>
          <li>
            <span className="api-step-num">2</span>
            <div>
              <strong>Faça requisições</strong>
              <p>
                Envie para <code className="api-chip">POST /api/v1/payments</code> para criar cobranças.
              </p>
            </div>
          </li>
          <li>
            <span className="api-step-num">3</span>
            <div>
              <strong>Configure webhooks</strong>
              <p>
                Receba notificações de pagamento em tempo real via <Link className="api-link" href="/dashboard/webhooks">Webhooks</Link>.
              </p>
            </div>
          </li>
          <li>
            <span className="api-step-num">4</span>
            <div>
              <strong>Consulte a documentação</strong>
              <p>
                Veja exemplos e referência completa da API na <Link className="api-link" href="/docs" target="_blank">documentação</Link>.
              </p>
            </div>
          </li>
        </ol>
      </section>
    </div>
  );
}
