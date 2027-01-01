import Link from 'next/link';
import { ApiDocs } from '@/components/api-docs';
import { CopyButton, ThemeToggle } from '@/components/client-ui';
import { API_VERSION } from '@/lib/api-spec';
import { SUPPORT_PHONES, supportUrl } from '@/lib/support';
import { appUrl } from '@/lib/util';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Documentação da API', description: 'Como colocar a Athenys Pay como gateway Pix em um checkout, bot ou loja.' };

const NOTICE = `{
  "id": "evt_...",
  "object": "event",
  "type": "payment.paid",
  "created": "2026-12-01T11:05:00.000Z",
  "data": {
    "id": "pay_...",
    "status": "paid",
    "amount_cents": 19700,
    "metadata": { "external_reference": "pedido-1234" }
  }
}`;

function Code({ title, text }: { title: string; text: string }) {
  return (
    <div className="code-block">
      <div className="code-head"><span className="small muted">{title}</span><CopyButton text={text} /></div>
      <pre>{text}</pre>
    </div>
  );
}

/** Documentação aberta: a equipe de um checkout ou de um bot lê sem criar conta. */
export default function PublicDocsPage() {
  const base = `${appUrl()}/api/${API_VERSION}`;
  const create = `curl -X POST ${base}/payments \\
  -H "Authorization: Bearer CHAVE_DO_VENDEDOR" \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: pedido-1234" \\
  -d '{
    "amount": 19700,
    "customer": { "name": "NOME", "email": "EMAIL", "document": "CPF", "phone": "CELULAR" },
    "external_reference": "pedido-1234",
    "postback_url": "https://sua-plataforma.com/avisos/athenys"
  }'`;
  const guide = (
    <>
      <h2>Coloque a Athenys na sua plataforma</h2>
      <p>Para checkouts e bots que deixam o vendedor escolher o gateway. O vendedor cola uma chave só, e a sua plataforma cria o Pix e recebe o aviso.</p>
      <ol className="docs-steps">
        <li>
          <h3>Peça a chave do vendedor</h3>
          <p>Um campo basta: <b>Chave secreta</b>, que começa com <code>sk_live_</code>. Ele cria a chave no painel, em Chaves de API, com permissão de escrita em Cobranças e pedidos.</p>
        </li>
        <li>
          <h3>Crie o Pix</h3>
          <p>O valor vai em centavos. Envie os quatro dados do comprador.</p>
          <Code title="Criar o Pix" text={create} />
        </li>
        <li>
          <h3>Mostre o Pix</h3>
          <p>A resposta traz, dentro de <code>pix</code>, tudo pronto para a tela ou para a conversa:</p>
          <ul className="docs-fields">
            <li><code>copy_paste_code</code><span>Código copia e cola</span></li>
            <li><code>qr_code_url</code><span>Endereço da imagem, para o bot enviar como foto</span></li>
            <li><code>qr_code_base64</code><span>A mesma imagem em PNG, dentro da resposta</span></li>
            <li><code>expires_at</code><span>Até quando dá para pagar</span></li>
          </ul>
        </li>
        <li>
          <h3>Libere quando o Pix cair</h3>
          <p>O aviso chega no <code>postback_url</code>. Antes de liberar, confirme com <code>GET {base}/payments/&#123;id&#125;</code> e só siga se <code>status</code> for <code>paid</code>. Responda com 200: se falhar, tentamos até 6 vezes.</p>
          <Code title="Aviso de Pix pago" text={NOTICE} />
        </li>
      </ol>
      <h3>Para a sua lista de gateways</h3>
      <ul className="docs-fields">
        <li><b>Nome</b><span>Athenys Pay</span></li>
        <li><b>Meio de pagamento</b><span>Pix</span></li>
        <li><b>Endereço da API</b><span><code>{base}</code></span></li>
        <li><b>Logo</b><span><a href="/icon-512.png" download="athenys-pay.png">Baixar em PNG</a></span></li>
        <li><b>Falar com a equipe</b><span>{SUPPORT_PHONES.map((s, i) => <span key={s.number}>{i ? ' ou ' : ''}<a href={supportUrl(s.number, 'quero colocar a Athenys Pay como gateway na minha plataforma.')} target="_blank" rel="noopener noreferrer">{s.label}</a></span>)}</span></li>
      </ul>
    </>
  );
  return (
    <div className="docs-page">
      <header>
        <Link href="/" className="logo"><i className="mark" /> ATHENYS <span>PAY</span></Link>
        <nav><ThemeToggle /><Link href="/login">Entrar</Link></nav>
      </header>
      <main className="content">
        <div className="page-head">
          <div><h1>Documentação da API</h1><p className="muted">Receba por Pix no seu checkout, bot ou loja.</p></div>
          <a className="btn-sm" href="/api/v1/openapi.json">Baixar OpenAPI (JSON)</a>
        </div>
        <ApiDocs guide={{ id: 'plataformas', title: 'Para checkouts e bots', body: guide }} keysHref="/login" />
      </main>
    </div>
  );
}
