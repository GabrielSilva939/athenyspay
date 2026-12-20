import Link from 'next/link';
import { resetPasswordAction } from '../actions/auth';
import { Flash } from '@/components/ui';
import { AuthStage } from '@/components/athenys-auth';
import { checkResetToken } from '@/lib/domain/password-reset';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Nova senha' };

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ t?: string; erro?: string }> }) {
  const sp = await searchParams;
  const token = sp.t ?? '';
  const valid = await checkResetToken(token);
  return (
    <AuthStage mode="login">
      <h1>Crie uma nova senha</h1>
      {valid ? (
        <>
          <p>Use pelo menos 8 caracteres. Ao salvar, os acessos abertos em outros aparelhos são encerrados.</p>
          <Flash erro={sp.erro} />
          <form action={resetPasswordAction}>
            <input type="hidden" name="t" value={token} />
            <label>
              Nova senha
              <input name="password" type="password" required minLength={8} autoComplete="new-password" />
            </label>
            <label>
              Confirmar nova senha
              <input name="password_confirm" type="password" required minLength={8} autoComplete="new-password" />
            </label>
            <button className="btn-primary btn-block" type="submit">Salvar nova senha</button>
          </form>
        </>
      ) : (
        <>
          <p>Este link venceu ou já foi usado. Peça um novo para continuar.</p>
          <Link className="btn btn-primary btn-block" href="/esqueci-senha">Pedir novo link</Link>
        </>
      )}
    </AuthStage>
  );
}
