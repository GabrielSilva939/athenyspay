import { ConsumeSecret } from '@/components/consume-secret';
import { requireMerchant, listApiKeys, readOneTimeSecret } from '@/lib/auth';
import { createApiKeyAction, revokeApiKeyAction } from '../actions';
import { CopyButton } from '@/components/client-ui';
import { Flash } from '@/components/ui';
import { ApiKeysView, type ApiKeyView } from '@/components/api-keys-view';
import { appUrl, formatDateTime } from '@/lib/util';
import { canOperate } from '@/lib/domain/users';
import { API_RESOURCES, scopeLabel } from '@/lib/api-scopes';

export const dynamic = 'force-dynamic';

export default async function ApiKeysPage({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const { merchant } = await requireMerchant();
  const sp = await searchParams;
  const keys = await listApiKeys(merchant.id);
  const revealed = await readOneTimeSecret('api_key');
  const base = `${appUrl()}/api/v1`;
  const resumoParaIA = [
    'API Athenys Pay',
    `Base: ${base}`,
    'Autenticação: header Authorization: Bearer <sua chave sk_...>',
    `Criar cobrança: POST ${base}/payments (corpo JSON, amount em centavos, e dados do cliente)`,
    `Documentação completa: ${appUrl()}/dashboard/docs`,
  ].join('\n');

  const keyViews: ApiKeyView[] = keys.map((k) => ({
    id: k.id,
    label: k.label,
    prefix: k.prefix,
    created: formatDateTime(k.created_at),
    lastUsed: formatDateTime(k.last_used_at),
    scopes: k.scopes ? (JSON.parse(k.scopes) as string[]).map(scopeLabel).join(', ') : 'acesso total (chave antiga)',
    revoked: Boolean(k.revoked_at),
  }));

  return (
    <ApiKeysView
      flash={<Flash ok={sp.ok} erro={sp.erro} />}
      revealed={revealed}
      revealedSlot={
        revealed ? (
          <section className="api-card api-revealed">
            <h2>Sua nova chave secreta</h2>
            <p>Copie agora. Por segurança, ela não será exibida novamente nesta página.</p>
            <div className="api-field">
              <span className="api-field-value">{revealed}</span>
            </div>
            <div style={{ marginTop: 10 }}>
              <CopyButton text={revealed} label="Copiar chave" className="api-btn-primary" />
            </div>
            <ConsumeSecret />
          </section>
        ) : null
      }
      resumoParaIA={resumoParaIA}
      keys={keyViews}
      canOperate={canOperate(merchant)}
      resources={API_RESOURCES}
      createAction={createApiKeyAction}
      revokeAction={revokeApiKeyAction}
    />
  );
}
