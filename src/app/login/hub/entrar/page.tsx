import { redirect } from 'next/navigation';
import { assertHubDoor, getAdminSession } from '@/lib/auth';
import { HUB } from '@/lib/domain/hub';
import { loginAdminAction } from '@/app/actions/auth';
import { SubmitButton } from '@/components/client-ui';
import { Flash } from '@/components/ui';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Entrar', robots: { index: false, follow: false } };

export default async function HubLoginPage({ searchParams }: { searchParams: Promise<{ erro?: string; ok?: string }> }) {
  if (await getAdminSession()) redirect(HUB);
  await assertHubDoor();
  const sp = await searchParams;
  return (
    <main className="hub-in">
      <div className="hub-in-box">
        <div className="logo"><i className="mark" /> ATHENYS <span>PAY</span></div>
        <h1>Acesso da equipe</h1>
        <p>Toda tentativa de entrada fica registrada.</p>
        <Flash ok={sp.ok} erro={sp.erro} />
        <form action={loginAdminAction}>
          <label>E-mail<input name="email" type="email" required autoComplete="username" autoFocus /></label>
          <label>Senha<input name="password" type="password" required autoComplete="current-password" /></label>
          <SubmitButton className="btn-primary btn-block" pendingLabel="Conferindo…">Continuar</SubmitButton>
        </form>
      </div>
    </main>
  );
}
