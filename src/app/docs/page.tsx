import Link from 'next/link';
import QRCode from 'qrcode';
import { ApiDocs } from '@/components/api-docs';
import { CopyButton, ThemeToggle } from '@/components/client-ui';
import { CodeTabs, DocsScene } from '@/components/docs/client';
import { CodeText, DocsCode } from '@/components/docs/code';
import { API_VERSION } from '@/lib/api-spec';
import { PAID_NOTICE, PIX_RESPONSE, checkKeyExample, createPixExamples } from '@/lib/docs-examples';
import { SUPPORT_PHONES, supportUrl } from '@/lib/support';
import { appUrl } from '@/lib/util';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Documentação da API', description: 'Como colocar a Athenys Pay como gateway Pix em um checkout, bot ou loja.' };

const talk = (number: string) => supportUrl(number, 'quero colocar a Athenys Pay como gateway na minha plataforma.');

/** Documentação aberta: a equipe de um checkout ou de um bot lê sem criar conta. */
export default async function PublicDocsPage() {
  const base = `${appUrl()}/api/${API_VERSION}`;
  const qr = await QRCode.toString('Athenys Pay: exemplo', { type: 'svg', margin: 0, errorCorrectionLevel: 'M' });
  const guide = (
    <>
      <section id="plataformas">
        <h2>Coloque em quatro passos</h2>
        <ol className="dst">
          <li>
            <div>
              <h3>Peça a chave do vendedor</h3>
              <p>Um campo basta: <b>Chave secreta</b>. Ela começa com <code>sk_live_</code> e o vendedor cria no painel, em Chaves de API, com escrita em Cobranças e pedidos.</p>
            </div>
            <DocsCode title="Conferir a chave" text={checkKeyExample(base)} />
          </li>
          <li>
            <div>
              <h3>Crie o Pix</h3>
              <p>Envie o valor em centavos e os quatro dados do comprador. O <code>external_reference</code> é o número do pedido na sua plataforma.</p>
            </div>
            <CodeTabs items={createPixExamples(base).map((e) => ({ ...e, view: <CodeText text={e.text} /> }))} />
          </li>
          <li>
            <div>
              <h3>Mostre o Pix</h3>
              <p>No checkout, use a imagem e o código copia e cola. No bot, mande o <code>qr_code_url</code> como foto na conversa.</p>
            </div>
            <DocsCode title="Resposta" text={PIX_RESPONSE} />
          </li>
          <li>
            <div>
              <h3>Libere quando o Pix cair</h3>
              <p>O aviso chega no seu <code>postback_url</code>. Responda com 200: se falhar, tentamos até 6 vezes.</p>
              <p>Antes de liberar, consulte <code>/payments/&#123;id&#125;</code> e só siga se <code>status</code> for <code>paid</code>.</p>
            </div>
            <DocsCode title="Aviso de Pix pago" text={PAID_NOTICE} />
          </li>
        </ol>
      </section>
      <section id="lista">
        <h2>Para a sua lista de gateways</h2>
        <div className="dk">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon-192.png" alt="Logo da Athenys Pay" width={64} height={64} />
          <dl>
            <div><dt>Nome</dt><dd>Athenys Pay</dd></div>
            <div><dt>Meio de pagamento</dt><dd>Pix</dd></div>
            <div><dt>Endereço da API</dt><dd><code>{base}</code> <CopyButton text={base} className="dc-copy" /></dd></div>
            <div><dt>Logo</dt><dd><a href="/icon-512.png" download="athenys-pay.png">Baixar em PNG</a></dd></div>
            <div><dt>Falar com a equipe</dt><dd>{SUPPORT_PHONES.map((s) => <a key={s.number} href={talk(s.number)} target="_blank" rel="noopener noreferrer">{s.label}</a>)}</dd></div>
          </dl>
        </div>
      </section>
    </>
  );
  return (
    <div className="docs-page">
      <header>
        <Link href="/" className="logo"><i className="mark" /> ATHENYS <span>PAY</span></Link>
        <nav><ThemeToggle /><Link href="/login">Entrar</Link></nav>
      </header>
      <main className="content">
        <div className="dh">
          <div>
            <h1>Athenys no seu checkout ou bot</h1>
            <p>O vendedor escolhe a Athenys na sua lista, cola uma chave e começa a receber por Pix. Aqui está tudo o que a sua equipe precisa para ligar.</p>
            <div className="dh-go">
              <a className="btn-primary" href="#plataformas">Ver os passos</a>
              <a className="btn" href={talk(SUPPORT_PHONES[0].number)} target="_blank" rel="noopener noreferrer">Falar com a equipe</a>
              <a className="btn" href="/api/v1/openapi.json">OpenAPI</a>
            </div>
          </div>
          <DocsScene qr={qr} />
        </div>
        <ApiDocs guide={guide} nav={[{ id: 'plataformas', title: 'Quatro passos' }, { id: 'lista', title: 'Lista de gateways' }]} keysHref="/login" />
      </main>
    </div>
  );
}
