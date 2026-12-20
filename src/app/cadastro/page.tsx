import Link from 'next/link';
import { redirect } from 'next/navigation';
import { registerAction } from '../actions/auth';
import { getCurrentUser } from '@/lib/auth';
import { Flash } from '@/components/ui';
import { AuthStage } from '@/components/athenys-auth';
import { RegisterForm } from '@/components/register-form';

export const dynamic = 'force-dynamic';

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const user = await getCurrentUser();
  if (user) redirect(user.role === 'admin' ? '/admin' : '/dashboard');
  const sp = await searchParams;
  return (
    <AuthStage mode="cadastro">
          <h1>Crie sua conta</h1>
          <p>Escolha se sua conta é de pessoa física (CPF) ou jurídica (CNPJ), preencha seus dados e acompanhe a análise no painel.</p>
          <Flash erro={sp.erro} />
          <RegisterForm action={registerAction} />
          <p className="small" style={{ marginTop: 16 }}>
            Já tem conta? <Link href="/login">Entrar</Link>
          </p>
        </AuthStage>
  );
}
