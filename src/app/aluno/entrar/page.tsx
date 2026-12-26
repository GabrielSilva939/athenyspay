import Link from 'next/link';
import { SubmitButton } from '@/components/client-ui';
import { checkLoginToken } from '@/lib/domain/students';
import { codeLoginAction, requestLoginAction, tokenLoginAction } from '../actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Entrar na área de membros' };

export default async function StudentLogin({ searchParams }: { searchParams: Promise<{ t?: string; email?: string; erro?: string }> }) {
  const { t, email, erro } = await searchParams;
  // O link do e-mail só entra com um clique aqui: antivírus e prévias que abrem links não gastam o acesso.
  const linkOk = t ? await checkLoginToken(t) : false;
  const error = erro ?? (t && !linkOk ? 'Este link venceu ou já foi usado. Peça um novo com o seu e-mail.' : null);

  return (
    <main className="al al-login">
      <div className="al-login-box">
        <span className="al-brand">ATHENYS</span>
        {linkOk ? (
          <>
            <h1>Seu acesso está pronto</h1>
            <p>Toque no botão para entrar. Você continua conectado neste aparelho por 30 dias.</p>
            <form action={tokenLoginAction}>
              <input type="hidden" name="token" value={t} />
              <SubmitButton className="al-btn" pendingLabel="Entrando…">Entrar</SubmitButton>
            </form>
          </>
        ) : email && !t ? (
          <>
            <h1>Digite o código</h1>
            <p>Se <b>{email}</b> tiver uma compra, o código chega em instantes. Olhe também o spam. Ele vale por 15 minutos.</p>
            {error ? <div className="al-error" role="alert">{error}</div> : null}
            <form action={codeLoginAction}>
              <input type="hidden" name="email" value={email} />
              <label htmlFor="code">Código de 6 números</label>
              <input id="code" name="code" className="al-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,8}" maxLength={8} required autoFocus />
              <SubmitButton className="al-btn" pendingLabel="Conferindo…">Entrar</SubmitButton>
            </form>
            <form action={requestLoginAction}>
              <input type="hidden" name="email" value={email} />
              <SubmitButton className="al-text" pendingLabel="Enviando…">Enviar outro código</SubmitButton>
            </form>
            <Link className="al-text" href="/aluno/entrar">Usar outro e-mail</Link>
          </>
        ) : (
          <>
            <h1>Entre na sua área de membros</h1>
            <p>Use o e-mail da compra. Enviamos um código para você entrar, sem senha.</p>
            {error ? <div className="al-error" role="alert">{error}</div> : null}
            <form action={requestLoginAction}>
              <label htmlFor="email">E-mail da compra</label>
              <input id="email" name="email" type="email" autoComplete="email" required placeholder="voce@email.com" />
              <SubmitButton className="al-btn" pendingLabel="Enviando…">Receber código</SubmitButton>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
