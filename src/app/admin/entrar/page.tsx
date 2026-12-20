import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getAdminSession } from '@/lib/auth';
import { loginAdminAction } from '../../actions/auth';
import { Flash } from '@/components/ui';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false, follow: false } };

export default async function AdminLoginPage({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const admin = await getAdminSession();
  if (admin) redirect('/admin');
  const sp = await searchParams;
  return (
    <div className="auth">
      <div className="auth-card">
        <div className="logo">
          <i className="mark" /> ATHENYS <span>PAY</span>
        </div>
        <div className="card">
          <h1>Painel administrativo</h1>
          <p>Acesso restrito à equipe Athenys Pay.</p>
          <Flash erro={sp.erro} />
          <form action={loginAdminAction}>
            <label>
              E-mail
              <input name="email" type="email" required autoComplete="username" />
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
        </div>
      </div>
    </div>
  );
}
