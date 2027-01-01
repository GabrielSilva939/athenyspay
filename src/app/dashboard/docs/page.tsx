import Link from 'next/link';
import { ApiDocs } from '@/components/api-docs';
import { CopyButton } from '@/components/client-ui';
import { PageHead } from '@/components/ui';
import { requireMerchant } from '@/lib/auth';
import { appUrl } from '@/lib/util';

export const dynamic = 'force-dynamic';

export default async function DocsPage() {
  await requireMerchant();
  const guide = (
    <section id="para-que">
      <h2>Você precisa disto?</h2>
      <p className="muted">Este é o manual para quem programa. Para vender com link ou com o checkout da Athenys, pode pular.</p>
      <ul className="dw">
        <li>
          <b>Uso outro checkout ou bot</b>
          <p>Se a Athenys estiver na lista de gateways dele, você só cola a sua chave.</p>
          <Link href="/dashboard/api-keys">Criar chave</Link>
        </li>
        <li>
          <b>Tenho minha própria loja</b>
          <p>A tela da loja monta o código pronto. Não precisa ler o manual.</p>
          <Link href="/dashboard/checkout-api">Conectar a loja</Link>
        </li>
        <li>
          <b>Tenho um programador</b>
          <p>Mande o endereço abaixo. Ele abre sem login.</p>
          <span><Link href="/docs" target="_blank">Abrir</Link><CopyButton text={`${appUrl()}/docs`} label="Copiar endereço" className="dc-copy" /></span>
        </li>
      </ul>
    </section>
  );
  return (
    <>
      <PageHead
        title="Documentação da API"
        description="O manual para ligar a Athenys a outro sistema."
        actions={<Link className="btn-sm btn-quiet" href="/api/v1/openapi.json">Baixar OpenAPI</Link>}
      />
      <ApiDocs guide={guide} nav={[{ id: 'para-que', title: 'Para que serve' }]} keysHref="/dashboard/api-keys" />
    </>
  );
}
