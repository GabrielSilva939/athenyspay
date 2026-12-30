import Link from 'next/link';
import { redirect } from 'next/navigation';
import QRCode from 'qrcode';
import { assertNotBlocked, challengeToken } from '@/lib/auth';
import { HUB, readChallenge, setupSecret } from '@/lib/domain/hub';
import { totpUri } from '@/lib/totp';
import { hubCodeAction } from '@/app/actions/auth';
import { CopyButton, SubmitButton } from '@/components/client-ui';
import { HubPresence } from '@/components/hub-presence';
import { BEAT_SECONDS } from '@/lib/domain/hub-visits';
import { Flash } from '@/components/ui';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Código', robots: { index: false, follow: false } };

export default async function HubCodePage({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  await assertNotBlocked();
  const sp = await searchParams;
  const c = await readChallenge(await challengeToken());
  if (!c) redirect(`${HUB}/entrar?erro=${encodeURIComponent(sp.erro ?? 'O tempo acabou. Entre com a senha de novo.')}`);
  const secret = c.ready ? null : await setupSecret(c.userId);
  const qr = secret ? await QRCode.toString(totpUri(secret, c.email), { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }) : null;
  return (
    <main className="hub-in">
      <HubPresence seconds={BEAT_SECONDS} />
      <div className="hub-in-box">
        <div className="logo"><i className="mark" /> ATHENYS <span>PAY</span></div>
        <h1>{secret ? 'Ligue seu celular' : 'Código do celular'}</h1>
        {secret ? (
          <>
            <p>No celular, abra o Google Authenticator, toque em + e leia este código. Só precisa fazer isso uma vez.</p>
            <div className="hub-qr" role="img" aria-label="Código para ligar o aplicativo" dangerouslySetInnerHTML={{ __html: qr! }} />
            <a className="btn btn-block hub-open" href={totpUri(secret, c.email)}>Estou neste celular: abrir no aplicativo</a>
            <details className="hub-key">
              <summary>Não consigo ler o código</summary>
              <p>No aplicativo, escolha digitar a chave e use:</p>
              <code>{secret.match(/.{1,4}/g)!.join(' ')}</code> <CopyButton text={secret} />
            </details>
          </>
        ) : <p>Digite os 6 números que aparecem no aplicativo autenticador.</p>}
        <Flash erro={sp.erro} />
        <form action={hubCodeAction}>
          <label>
            {secret ? 'Número que apareceu no aplicativo' : 'Código'}
            <input className="hub-code" name="code" required autoFocus={!secret} autoComplete="one-time-code" inputMode={secret ? 'numeric' : undefined} maxLength={14} placeholder="000000" />
          </label>
          <SubmitButton className="btn-primary btn-block" pendingLabel="Conferindo…">Entrar</SubmitButton>
        </form>
        <p className="small">{secret ? null : 'Sem o celular? Use um dos códigos reserva. '}<Link href={`${HUB}/entrar`}>Trocar de conta</Link></p>
      </div>
    </main>
  );
}
