import Link from 'next/link';
import type { ReactNode } from 'react';
import { CopyButton } from '@/components/client-ui';
import { requireMerchant } from '@/lib/auth';
import { appUrl } from '@/lib/util';

export const dynamic = 'force-dynamic';

/** Uma situação por linha. Só uma fica aberta, com um botão. */
function Choice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details name="onde">
      <summary>{title}</summary>
      <div>{children}</div>
    </details>
  );
}

/** O vendedor escolhe a situação dele e vai para a tela certa. A parte técnica fica só em /docs, a página do programador. */
export default async function DocsPage() {
  await requireMerchant();
  return (
    <div className="dq">
      <h1>Onde você quer usar a Athenys?</h1>
      <Choice title="Em um checkout ou bot que eu já uso">
        <p>Procure <b>Athenys Pay</b> na lista de gateways dele e cole a sua chave. Se não aparecer, <Link href="/dashboard/suporte">avise a gente</Link>.</p>
        <Link className="btn-primary" href="/dashboard/api-keys">Criar minha chave</Link>
      </Choice>
      <Choice title="No meu próprio site">
        <p>A Athenys monta o código pronto. É só colar no seu site.</p>
        <Link className="btn-primary" href="/dashboard/checkout-api">Conectar meu site</Link>
      </Choice>
      <Choice title="Meu programador vai cuidar disso">
        <p>Mande o manual para ele. O endereço abre sem login.</p>
        <CopyButton text={`${appUrl()}/docs`} label="Copiar endereço do manual" className="btn-primary" />
      </Choice>
      <p className="dq-end">Vende por link de pagamento? Então não precisa de nada daqui.</p>
    </div>
  );
}
