import { notFound } from 'next/navigation';
import { readHubLink } from '@/lib/domain/hub-door';
import { allowDeviceAction } from '@/app/actions/auth';
import { SubmitButton } from '@/components/client-ui';
import { Flash } from '@/components/ui';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Liberar aparelho', robots: { index: false, follow: false }, referrer: 'no-referrer' as const };

/** O link só é gasto no botão: abrir a página, ou a prévia de um aplicativo de mensagens, não libera nada. */
export default async function AllowDevicePage({ searchParams }: { searchParams: Promise<{ t?: string; erro?: string }> }) {
  const sp = await searchParams;
  const token = typeof sp.t === 'string' ? sp.t : '';
  if (!(await readHubLink(token, 'aparelho'))) notFound();
  return (
    <main className="hub-in">
      <div className="hub-in-box">
        <div className="logo"><i className="mark" /> ATHENYS <span>PAY</span></div>
        <h1>Liberar este aparelho</h1>
        <p>Depois de liberar, este navegador passa a abrir a tela de entrada. A senha e o código do celular continuam sendo pedidos.</p>
        <Flash erro={sp.erro} />
        <form action={allowDeviceAction}>
          <input type="hidden" name="t" value={token} />
          <SubmitButton className="btn-primary btn-block" pendingLabel="Liberando…">Liberar e entrar</SubmitButton>
        </form>
      </div>
    </main>
  );
}
