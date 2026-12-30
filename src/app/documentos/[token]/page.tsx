import { DocCapture } from '@/components/doc-capture';
import { getKycItems } from '@/lib/domain/kyc';
import { openKycLink } from '@/lib/domain/kyc-link';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Fotos dos documentos', referrer: 'no-referrer' as const };

/** Aberta pelo QR Code, no celular. Não exige entrar na conta e não mostra nenhum dado do cadastro além do nome da loja. */
export default async function PhoneDocuments({ params }: { params: Promise<{ token: string }> }) {
  const link = await openKycLink((await params).token);
  const items = link ? (await getKycItems(link.merchant)).filter((i) => i.required) : [];
  return (
    <main className="kc-page">
      <header><div className="logo"><span className="mark" aria-hidden />ATHENYS <span>PAY</span></div></header>
      {link ? (
        <>
          <h1>Fotos dos documentos</h1>
          <p>Cadastro da loja <b>{link.merchant.brand_name}</b>. Se você não está fazendo este cadastro, feche esta página.</p>
          <DocCapture token={(await params).token} items={items.map((i) => ({ kind: i.kind, state: i.state, reviewNote: i.file?.reviewNote ?? null }))} />
          <p className="small kc-foot">As fotos vão direto para a equipe da Athenys, só para conferir o cadastro.</p>
        </>
      ) : (
        <>
          <h1>Este link não vale mais</h1>
          <p>O QR Code vence em 20 minutos ou quando o cadastro é enviado. Gere outro em Cadastro, no computador.</p>
        </>
      )}
    </main>
  );
}
