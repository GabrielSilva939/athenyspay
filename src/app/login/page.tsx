import Link from 'next/link';
import { loginAction } from '../actions/auth';
import { getCurrentUser } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { Flash } from '@/components/ui';
import { AuthStage } from '@/components/athenys-auth';

export const dynamic = 'force-dynamic';

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ erro?: string; ok?: string }> }) {
  const user = await getCurrentUser();
  if (user) redirect(user.role === 'admin' ? '/admin' : '/dashboard');
  const sp = await searchParams;
  return (
    <AuthStage mode="login">
          <h1>Bem-vindo de volta</h1>
          <p>Acesse sua conta para acompanhar sua operação.</p>
          <Flash ok={sp.ok} erro={sp.erro} />
          <form action={loginAction}>
            <label>
              E-mail
              <input name="email" type="email" required autoComplete="email" placeholder="voce@empresa.com" />
            </label>
            <label>
              Senha
              <input name="password" type="password" required autoComplete="current-password" />
            </label>
            <p className="small" style={{ margin: '-6px 0 14px', textAlign: 'right' }}>
              <Link href="/esqueci-senha">Esqueci a senha</Link>
            </p>
            <button className="btn-primary btn-block" type="submit">
              Entrar
            </button>
          </form>
          <p className="small" style={{ marginTop: 16 }}>
            Ainda não tem conta? <Link href="/cadastro">Criar conta de lojista</Link>
          </p>
        </AuthStage>
  );
}
