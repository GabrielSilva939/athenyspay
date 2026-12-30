import QRCode from 'qrcode';
import { CopyButton } from './client-ui';
import { ConsumeSecret } from './consume-secret';

/** Link de uso único recém-criado: aparece uma vez, para copiar ou ler com a câmera. */
export async function HubLink({ link, title, children }: { link: string; title: string; children: React.ReactNode }) {
  const qr = await QRCode.toString(link, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' });
  return (
    <section className="hub-codes hub-link">
      <ConsumeSecret />
      <div>
        <h2>{title}</h2>
        {children}
        <code>{link}</code>
        <CopyButton text={link} label="Copiar link" />
      </div>
      <div className="hub-qr" role="img" aria-label="QR Code do link" dangerouslySetInnerHTML={{ __html: qr }} />
    </section>
  );
}
