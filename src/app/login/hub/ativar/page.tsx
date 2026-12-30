import { notFound } from 'next/navigation';
import { OWNER_PASSWORD_MIN, ownerSetupOpen } from '@/lib/domain/owner-setup';
import { activateOwnerAction } from '@/app/actions/auth';
import { SubmitButton } from '@/components/client-ui';
import { Flash } from '@/components/ui';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Ativar acesso', robots: { index: false, follow: false }, referrer: 'no-referrer' as const };

export default async function OwnerSetupPage({ searchParams }: { searchParams: Promise<{ t?: string; erro?: string }> }) {
  const sp = await searchParams;
  const token = typeof sp.t === 'string' ? sp.t : '';
  if (!(await ownerSetupOpen(token))) notFound();
  return (
    <main className="hub-in">
      <div className="hub-in-box">
        <div className="logo"><i className="mark" /> ATHENYS <span>PAY</span></div>
        <h1>Crie o seu acesso</h1>
        <p>Esta será a conta principal do painel. Escolha uma senha que você não usa em outro lugar.</p>
        <Flash erro={sp.erro} />
        <form action={activateOwnerAction}>
          <input type="hidden" name="t" value={token} />
          <label>Seu nome<input name="name" required minLength={2} maxLength={80} autoComplete="name" autoFocus /></label>
          <label>E-mail<input name="email" type="email" required maxLength={254} autoComplete="username" /></label>
          <label>Senha, com {OWNER_PASSWORD_MIN} caracteres ou mais<input name="password" type="password" required minLength={OWNER_PASSWORD_MIN} autoComplete="new-password" /></label>
          <label>Repita a senha<input name="confirm" type="password" required minLength={OWNER_PASSWORD_MIN} autoComplete="new-password" /></label>
          <SubmitButton className="btn-primary btn-block" pendingLabel="Criando…">Criar acesso</SubmitButton>
        </form>
      </div>
    </main>
  );
}
