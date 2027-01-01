import Link from 'next/link';
import type { ReactNode } from 'react';
import { DocsNav } from '@/components/docs/client';
import { DocsCode } from '@/components/docs/code';
import { simulationEnabled } from '@/lib/domain/settings';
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

const WEBHOOK_VERIFY_NODE = `import crypto from 'node:crypto';

// req.rawBody = corpo bruto da requisição (antes do JSON.parse)
export function verifyAthenys(rawBody, signatureHeader, secret, toleranceSec = 300) {
  const parts = Object.fromEntries(signatureHeader.split(',').map((p) => p.split('=')));
  const timestamp = Number(parts.t);
  if (!timestamp || Math.abs(Date.now() / 1000 - timestamp) > toleranceSec) return false;
  const expected = crypto.createHmac('sha256', secret).update(\`\${timestamp}.\${rawBody}\`).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(parts.v1 ?? ''));
}`;

const HANDOFF_FIELDS: [string, string][] = [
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

/** Uma linha da referência: fechada mostra só o nome; aberta, a explicação à esquerda e o código à direita. */
function Row({ id, tag, title, path, text, code }: { id: string; tag: string; title: string; path?: string; text: ReactNode; code: ReactNode }) {
  return (
    <details className="dx" id={id}>
      <summary>
        <span className={`dx-tag dx-${tag.toLowerCase()}`}>{tag}</span>
        <b>{title}</b>
        {path ? <code>{path}</code> : null}
      </summary>
      <div className="dx-body"><div className="dx-text">{text}</div><div className="dx-code">{code}</div></div>
    </details>
  );
}

const WHERE = { path: 'no endereço', query: 'no endereço', header: 'no cabeçalho', body: '' } as const;

/** Trechos entre crases viram código. */
const rich = (t: string) => t.split('`').map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part));

function Endpoint({ ep, base }: { ep: SpecEndpoint; base: string }) {
  const url = `${base}${ep.path.replace('/api/v1', '')}`;
  const body = ep.requestExample ? ` \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify(ep.requestExample, null, 2).replace(/\n/g, '\n  ')}'` : '';
  const curl = `curl${ep.method === 'GET' ? '' : ` -X ${ep.method}`} "${url}" \\\n  -H "Authorization: Bearer sk_live_..."${body}`;
  return (
    <Row
      id={ep.id}
      tag={ep.method}
      title={ep.summary}
      path={ep.path.replace('/api/v1', '')}
      text={
        <>
          <p>{rich(ep.description)}</p>
          {ep.params.length ? (
            <ul className="dx-params">
              {ep.params.map((p) => (
                <li key={`${p.in}-${p.name}`}>
                  <div><code>{p.name}</code><small>{[p.type, WHERE[p.in]].filter(Boolean).join(', ')}</small>{p.required ? <em>obrigatório</em> : null}</div>
                  <p>{rich(p.description)}</p>
                </li>
              ))}
            </ul>
          ) : null}
          {ep.errors.length ? (
            <ul className="dx-errors">
              {ep.errors.map((e) => <li key={`${e.code}-${e.status}`}><code>{e.status}</code><span><code>{e.code}</code> {e.meaning}</span></li>)}
            </ul>
          ) : null}
        </>
      }
      code={
        <>
          <DocsCode title="Pedido" text={curl} />
          <DocsCode title="Resposta" text={JSON.stringify(ep.responseExample, null, 2)} />
        </>
      }
    />
  );
}

const Pairs = ({ rows }: { rows: [string, string][] }) => (
  <ul className="dx-pairs">{rows.map(([name, use]) => <li key={name}><code>{name}</code><span>{use}</span></li>)}</ul>
);

/** Referência da API: a mesma no painel e na página aberta /docs. `guide` entra antes de tudo, com os atalhos dele no índice. */
export function ApiDocs({ guide, nav, keysHref }: { guide: ReactNode; nav: { id: string; title: string }[]; keysHref: string }) {
  const base = `${appUrl()}/api/${API_VERSION}`;
  const endpoints = API_ENDPOINTS.filter((e) => e.id !== 'simulate-payment' || simulationEnabled());
  const groups = API_GROUPS.filter((g) => g.id !== 'intro' && g.id !== 'errors');
  const items = [...nav, { id: 'intro', title: 'Antes de começar' }, ...groups.map((g) => ({ id: `g-${g.id}`, title: g.title })), { id: 'errors', title: 'Erros' }];

  return (
    <div className="dl">
      <DocsNav items={items} />
      <div className="dl-main">
        {guide}
        <section id="intro">
          <h2>Antes de começar</h2>
          <ul className="dl-notes">
            <li><b>Uma chave</b><span>Ela é criada em <Link href={keysHref}>Chaves de API</Link> e vai no cabeçalho <code>Authorization: Bearer</code>. Nunca a coloque no navegador.</span></li>
            <li><b>Valores em centavos</b><span><code>1050</code> quer dizer R$ 10,50.</span></li>
            <li><b>Sem cobrança repetida</b><span>Mande o número do pedido em <code>Idempotency-Key</code>. Se repetir, volta o mesmo Pix.</span></li>
            <li><b>Todo Pix é de verdade</b><span>Para testar, use um valor baixo.</span></li>
          </ul>
        </section>

        <section>
          <h2>Todas as funções</h2>
          <p className="muted">Toque em uma linha para ver o que enviar e o que volta.</p>
          {groups.map((g) => (
            <div key={g.id} className="dl-group" id={`g-${g.id}`}>
              <h3>{g.title}</h3>
              {endpoints.filter((e) => e.group === g.id).map((ep) => <Endpoint key={ep.id} ep={ep} base={base} />)}
              {g.id === 'checkouts' ? (
                <Row
                  id="dados-da-loja"
                  tag="Form"
                  title="Enviar dados já preenchidos, sem chave"
                  path="/l/{link}/pedido"
                  text={
                    <>
                      <p>Se a loja já pediu nome, CPF ou endereço, envie o formulário dela para o checkout. O comprador cai direto no Pix, ou responde só o que faltar.</p>
                      <Pairs rows={HANDOFF_FIELDS} />
                      <p>Todos os campos são opcionais, e os nomes em inglês (<code>name</code>, <code>phone</code>, <code>zip</code>) também funcionam. Cor, tamanho, quantidade e UTMs vão no endereço do formulário.</p>
                      <p>Os dados do comprador nunca vão no endereço. Eles ficam no navegador dele por 30 minutos.</p>
                    </>
                  }
                  code={<DocsCode title="Formulário da loja" text={HANDOFF_HTML.replace('{APP}', appUrl())} />}
                />
              ) : null}
              {g.id === 'webhooks' ? (
                <Row
                  id="webhook-signature"
                  tag="Aviso"
                  title="Eventos e assinatura"
                  text={
                    <>
                      <p>Cada aviso é um POST com JSON. Confira a assinatura antes de usar.</p>
                      <Pairs rows={WEBHOOK_EVENTS_DOC.map((e) => [e.type, e.when])} />
                      <p>Cabeçalhos de cada aviso:</p>
                      <Pairs rows={WEBHOOK_HEADERS_DOC.map((h) => [h.header, h.meaning])} />
                      <p>Aviso que falha é reenviado sozinho. Use <code>athenys-delivery</code> para ignorar repetidos.</p>
                    </>
                  }
                  code={<DocsCode title="Conferir em Node.js" text={WEBHOOK_VERIFY_NODE} />}
                />
              ) : null}
            </div>
          ))}
        </section>

        <section id="errors">
          <h2>Erros</h2>
          <p className="muted">Todo erro volta como <code>{'{ "error": { "type", "code", "message" } }'}</code>.</p>
          <ul className="dx-errors dx-wide">
            {ERROR_DOC.map((e) => <li key={e.code + e.status}><code>{e.status}</code><span><code>{e.code}</code> {e.meaning}</span></li>)}
          </ul>
        </section>
      </div>
    </div>
  );
}
