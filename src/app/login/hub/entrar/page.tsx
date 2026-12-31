import { redirect } from 'next/navigation';
import { assertNotBlocked, getAdminSession } from '@/lib/auth';
import { hubReturn } from '@/lib/hub-return';
import { loginAdminAction } from '@/app/actions/auth';
import { SubmitButton } from '@/components/client-ui';
import { HubPresence } from '@/components/hub-presence';
import { HubResume } from '@/components/hub-return';
import { BEAT_SECONDS } from '@/lib/domain/hub-visits';
import { Flash } from '@/components/ui';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Entrar', robots: { index: false, follow: false } };

export default async function HubLoginPage({ searchParams }: { searchParams: Promise<{ erro?: string; ok?: string; volta?: string }> }) {
  const sp = await searchParams;
  const to = hubReturn(sp.volta);
  if (await getAdminSession()) redirect(to);
  await assertNotBlocked();
  return (
    <main className="hub-in">
      <HubPresence seconds={BEAT_SECONDS} />
      <HubResume to={to} />
      <div className="hub-in-box">
        <div className="logo"><i className="mark" /> ATHENYS <span>PAY</span></div>
        <h1>Acesso da equipe</h1>
        <p>Todo acesso a esta página fica registrado.</p>
        <Flash ok={sp.ok} erro={sp.erro} />
        <form action={loginAdminAction}>
          <input type="hidden" name="volta" value={to} />
          <label>E-mail<input name="email" type="email" required autoComplete="username" autoFocus /></label>
          <label>Senha<input name="password" type="password" required autoComplete="current-password" /></label>
          <SubmitButton className="btn-primary btn-block" pendingLabel="Conferindo…">Continuar</SubmitButton>
        </form>
      </div>
    </main>
  );
}
