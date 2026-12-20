import Link from 'next/link';
import { forgotPasswordAction } from '../actions/auth';
import { Flash } from '@/components/ui';
import { AuthStage } from '@/components/athenys-auth';
import { RESET_MINUTES } from '@/lib/domain/password-reset';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Esqueci a senha' };

export default async function ForgotPage({ searchParams }: { searchParams: Promise<{ erro?: string; enviado?: string }> }) {
  const sp = await searchParams;
  return (
    <AuthStage mode="login">
      <h1>Recuperar acesso</h1>
      {sp.enviado ? (
        <>
          <p>Se existir uma conta com esse e-mail, enviamos um link para criar uma nova senha. Ele vale por {RESET_MINUTES} minutos. Confira também a caixa de spam.</p>
          <Link className="btn btn-primary btn-block" href="/login">Voltar para o login</Link>
        </>
      ) : (
        <>
          <p>Digite o e-mail da sua conta. Enviaremos um link para você criar uma nova senha.</p>
          <Flash erro={sp.erro} />
          <form action={forgotPasswordAction}>
            <label>
              E-mail
              <input name="email" type="email" required autoComplete="email" placeholder="voce@empresa.com" />
            </label>
            <button className="btn-primary btn-block" type="submit">Enviar link</button>
          </form>
          <p className="small" style={{ marginTop: 16 }}>
            Lembrou a senha? <Link href="/login">Entrar</Link>
          </p>
        </>
      )}
    </AuthStage>
  );
}
