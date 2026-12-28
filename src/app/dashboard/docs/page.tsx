import Link from 'next/link';
import { requireMerchant } from '@/lib/auth';
import { PageHead } from '@/components/ui';
import { CopyButton } from '@/components/client-ui';
import { appUrl } from '@/lib/util';
import {
  API_ENDPOINTS,
  API_GROUPS,
  API_VERSION,
  ERROR_DOC,
  WEBHOOK_EVENTS_DOC,
  WEBHOOK_HEADERS_DOC,
  type SpecEndpoint,
} from '@/lib/api-spec';

export const dynamic = 'force-dynamic';

const WEBHOOK_VERIFY_NODE = `import crypto from 'node:crypto';

// req.rawBody = corpo bruto da requisição (antes do JSON.parse)
export function verifyChacalpay(rawBody, signatureHeader, secret, toleranceSec = 300) {
  const parts = Object.fromEntries(signatureHeader.split(',').map((p) => p.split('=')));
  const timestamp = Number(parts.t);
  if (!timestamp || Math.abs(Date.now() / 1000 - timestamp) > toleranceSec) return false;
  const expected = crypto.createHmac('sha256', secret).update(\`\${timestamp}.\${rawBody}\`).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(parts.v1 ?? ''));
}`;

const QUICKSTART_CURL = `curl -X POST ${'{BASE}'}/payments \\
  -H "Authorization: Bearer sk_test_..." \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: pedido-1234" \\
  -d '{"amount": 10000, "customer": {"name": "Ana Souza"}}'`;

const HANDOFF_FIELDS = [
  ['nome, email, telefone', 'Quem compra'],
  ['cpf ou cnpj', 'Com CNPJ, envie também empresa'],
  ['cep, rua, numero, complemento, bairro, cidade, uf', 'Só o CEP e o número já bastam: o checkout busca o resto'],
];

const HANDOFF_HTML = `<form method="post" action="{APP}/l/SEU_LINK/pedido?cor=preto&qtd=1">
  <input name="nome" value="Marina Alves">
  <input name="email" value="marina@email.com">
  <input name="telefone" value="11988887777">
  <input name="cpf" value="52998224725">
  <input name="cep" value="01310100">
  <input name="numero" value="100">
  <button>Pagar com Pix</button>
</form>`;

function EndpointCard({ ep, base }: { ep: SpecEndpoint; base: string }) {
  const url = `${base}${ep.path.replace('/api/v1', '')}`;
  const curlBody = ep.requestExample ? ` \\\n  -d '${JSON.stringify(ep.requestExample)}'` : '';
  const curl = `curl -X ${ep.method} "${url}" \\\n  -H "Authorization: Bearer sk_test_..."${ep.method !== 'GET' ? ' \\\n  -H "Content-Type: application/json"' : ''}${curlBody}`;
  return (
    <section className="card endpoint" id={ep.id}>
      <div className="endpoint-head">
        <span className={`method method-${ep.method.toLowerCase()}`}>{ep.method}</span>
        <code className="endpoint-path">{ep.path}</code>
      </div>
      <h3>{ep.summary}</h3>
      <p>{ep.description}</p>

      {ep.params.length > 0 ? (
        <div className="table-wrap">
          <table className="params">
            <thead>
              <tr>
                <th>Parâmetro</th>
                <th>Local</th>
                <th>Tipo</th>
                <th>Obrigatório</th>
                <th>Descrição</th>
              </tr>
            </thead>
            <tbody>
              {ep.params.map((p) => (
                <tr key={`${p.in}-${p.name}`}>
                  <td><code>{p.name}</code></td>
                  <td className="small">{p.in}</td>
                  <td className="small">{p.type}</td>
                  <td className="small">{p.required ? 'Sim' : 'Não'}</td>
                  <td className="small">{p.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="small muted">Sem parâmetros.</p>
      )}

      <div className="code-block">
        <div className="code-head">
          <span className="small muted">Exemplo de requisição</span>
          <CopyButton text={curl} label="Copiar" />
        </div>
        <pre>{curl}</pre>
      </div>

      {ep.requestExample ? (
        <div className="code-block">
          <div className="code-head"><span className="small muted">Corpo</span></div>
          <pre>{JSON.stringify(ep.requestExample, null, 2)}</pre>
        </div>
      ) : null}

      <div className="code-block">
        <div className="code-head"><span className="small muted">Resposta 200</span></div>
        <pre>{JSON.stringify(ep.responseExample, null, 2)}</pre>
      </div>

      {ep.errors.length > 0 ? (
        <details className="errors-details">
          <summary>Erros possíveis ({ep.errors.length})</summary>
          <ul className="small">
            {ep.errors.map((e) => (
              <li key={`${ep.id}-${e.code}-${e.status}`}>
                <code>{e.status}</code> <code>{e.code}</code>: {e.meaning}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

export default async function DocsPage() {
  await requireMerchant();
  const base = `${appUrl()}/api/${API_VERSION}`;

  return (
    <>
      <PageHead
        title="Documentação da API"
        description="Referência completa para integrar sua aplicação. Todos os valores monetários são inteiros em centavos."
        actions={
          <Link className="btn-sm" href="/api/v1/openapi.json">
            Baixar OpenAPI (JSON)
          </Link>
        }
      />

      <div className="docs-layout">
        <aside className="docs-toc card">
          <div className="small muted">Base URL</div>
          <code className="small docs-base">{base}</code>
          {API_GROUPS.map((g) => (
            <div key={g.id} className="docs-toc-group">
              <div className="group">{g.title}</div>
              {API_ENDPOINTS.filter((e) => e.group === g.id).map((e) => (
                <a key={e.id} href={`#${e.id}`} className="docs-toc-link">
                  <span className={`method-dot method-${e.method.toLowerCase()}`} />
                  {e.summary}
                </a>
              ))}
              {g.id === 'intro' ? <a href="#intro" className="docs-toc-link">Começar</a> : null}
              {g.id === 'intro' ? <a href="#dados-da-loja" className="docs-toc-link">Dados já preenchidos na loja</a> : null}
              {g.id === 'webhooks' ? <a href="#webhook-signature" className="docs-toc-link">Verificar assinatura</a> : null}
            </div>
          ))}
        </aside>

        <div className="docs-main">
          <section className="card" id="intro">
            <h2>Começar</h2>
            <p>
              Crie uma chave em <Link href="/dashboard/api-keys">Chaves de API</Link>. Envie-a no cabeçalho{' '}
              <code>Authorization: Bearer</code>. Chaves <code>sk_test_</code> usam o ambiente de testes (com simulação de
              pagamento). Nunca use a chave no navegador.
            </p>
            <div className="code-block">
              <div className="code-head">
                <span className="small muted">Primeira cobrança</span>
                <CopyButton text={QUICKSTART_CURL.replace('{BASE}', base)} label="Copiar" />
              </div>
              <pre>{QUICKSTART_CURL.replace('{BASE}', base)}</pre>
            </div>
            <ul className="small">
              <li>Repita requisições de criação com o mesmo <code>Idempotency-Key</code> para evitar cobranças duplicadas.</li>
              <li>Use webhooks para reagir a pagamentos. Consultar a API em loop não é necessário.</li>
              <li>Valores são sempre inteiros em centavos: <code>1050</code> = R$ 10,50.</li>
            </ul>
          </section>

          <section className="card endpoint" id="dados-da-loja">
            <h3>Dados já preenchidos na loja</h3>
            <p>
              Se a loja já pediu nome, CPF ou endereço, envie o formulário dela para o checkout. O comprador cai direto no Pix, ou responde só o que
              faltar. Não precisa de chave de API.
            </p>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Campos</th><th>Para que servem</th></tr>
                </thead>
                <tbody>
                  {HANDOFF_FIELDS.map(([names, use]) => (
                    <tr key={names}><td><code>{names}</code></td><td className="small">{use}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="code-block">
              <div className="code-head">
                <span className="small muted">Formulário da loja</span>
                <CopyButton text={HANDOFF_HTML.replace('{APP}', appUrl())} label="Copiar" />
              </div>
              <pre>{HANDOFF_HTML.replace('{APP}', appUrl())}</pre>
            </div>
            <ul className="small">
              <li>Todos os campos são opcionais. Os nomes em inglês (<code>name</code>, <code>phone</code>, <code>zip</code>…) também funcionam.</li>
              <li>Cor, tamanho, quantidade e UTMs vão no endereço do formulário, como em um link normal.</li>
              <li>Os dados do comprador nunca vão no endereço. Eles ficam no navegador dele por 30 minutos.</li>
            </ul>
          </section>

          {API_GROUPS.filter((g) => g.id !== 'intro' && g.id !== 'errors').map((g) => (
            <div key={g.id}>
              <h2 className="docs-group-title">{g.title}</h2>
              {API_ENDPOINTS.filter((e) => e.group === g.id).map((ep) => (
                <EndpointCard key={ep.id} ep={ep} base={base} />
              ))}
              {g.id === 'webhooks' ? (
                <section className="card endpoint" id="webhook-signature">
                  <h3>Eventos e assinatura</h3>
                  <p>Cada entrega é um POST com JSON. Valide a assinatura antes de processar o evento.</p>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr><th>Evento</th><th>Quando</th></tr>
                      </thead>
                      <tbody>
                        {WEBHOOK_EVENTS_DOC.map((e) => (
                          <tr key={e.type}><td><code>{e.type}</code></td><td className="small">{e.when}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="table-wrap" style={{ marginTop: 12 }}>
                    <table>
                      <thead>
                        <tr><th>Cabeçalho</th><th>Significado</th></tr>
                      </thead>
                      <tbody>
                        {WEBHOOK_HEADERS_DOC.map((h) => (
                          <tr key={h.header}><td><code>{h.header}</code></td><td className="small">{h.meaning}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="code-block">
                    <div className="code-head">
                      <span className="small muted">Verificação em Node.js</span>
                      <CopyButton text={WEBHOOK_VERIFY_NODE} label="Copiar" />
                    </div>
                    <pre>{WEBHOOK_VERIFY_NODE}</pre>
                  </div>
                  <p className="small muted">
                    Entregas que falham são reenviadas automaticamente. Você também pode reenviar uma entrega manualmente em
                    Webhooks. Use o cabeçalho <code>chacalpay-delivery</code> para ignorar duplicatas.
                  </p>
                </section>
              ) : null}
            </div>
          ))}

          <section className="card endpoint" id="errors">
            <h2>Erros e limites</h2>
            <p>Erros seguem o formato <code>{'{ "error": { "type", "code", "message" } }'}</code>.</p>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Status</th><th>Código</th><th>Significado</th></tr>
                </thead>
                <tbody>
                  {ERROR_DOC.map((e) => (
                    <tr key={e.code + e.status}>
                      <td><code>{e.status}</code></td>
                      <td><code>{e.code}</code></td>
                      <td className="small">{e.meaning}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
