import { notFound } from 'next/navigation';
import type { CSSProperties } from 'react';
import { db } from '@/lib/db';
import { getActivePaymentLink } from '@/lib/domain/links';
import { listOrderBumps } from '@/lib/domain/growth';
import { PixelScripts, loadPixels } from '@/components/pixels';
import { payLinkAction } from './actions';
import { Flash } from '@/components/ui';
import { formatBRL } from '@/lib/util';
import type { MerchantRow } from '@/lib/types';

export const dynamic = 'force-dynamic';

export const metadata = { robots: { index: false, follow: false } };

export default async function PaymentLinkPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ erro?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const link = await getActivePaymentLink(id);
  if (!link) notFound();
  const merchant = await db().first<MerchantRow>('SELECT * FROM merchants WHERE id = ?', [link.merchant_id]);
  const brandColor = merchant?.brand_color ?? '#ff7a00';
  const brandName = merchant?.brand_name ?? 'Loja';
  const action = payLinkAction.bind(null, link.id);
  const bumps = await listOrderBumps(link.id);
  const pixels = await loadPixels(link.merchant_id);

  return (
    <div className="public" style={{ '--orange': brandColor } as CSSProperties}>
      <div className="public-card" style={{ maxWidth: 520 }}>
        <div className="card" style={{ padding: 28 }}>
          <div className="brand-head">
            <div className="brand-mark" style={{ background: brandColor }}>
              {merchant?.brand_logo_url ? <img src={merchant.brand_logo_url} alt="" /> : brandName.slice(0, 1).toUpperCase()}
            </div>
            <div>
              <strong>{brandName}</strong>
              <div className="small muted">Pagamento via Pix</div>
            </div>
          </div>
          <h1 style={{ fontSize: 22 }}>{link.name}</h1>
          {link.description ? <p>{link.description}</p> : null}
          <div className="amount-big" style={{ color: brandColor, marginBottom: 18 }}>{formatBRL(link.amount_cents)}</div>

          <Flash erro={sp.erro} />
          <form action={action}>
            <label>
              Nome completo
              <input name="name" required minLength={2} maxLength={120} autoComplete="name" />
            </label>
            <label>
              E-mail
              <input name="email" type="email" required autoComplete="email" />
            </label>
            <label>
              CPF (opcional)
              <input name="document" inputMode="numeric" placeholder="Somente números" />
            </label>
            {bumps.map((b) => (
              <label key={b.id} className="bump-option">
                <input type="checkbox" name="bump" value={b.id} />
                <span>
                  <strong>{b.title}</strong> · <span style={{ color: brandColor }}>+{formatBRL(b.amount_cents)}</span>
                  {b.description ? <span className="small muted" style={{ display: 'block' }}>{b.description}</span> : null}
                </span>
              </label>
            ))}
            <label>
              Cupom de desconto (opcional)
              <input name="coupon" maxLength={30} autoComplete="off" placeholder="CODIGO" style={{ textTransform: 'uppercase' }} />
            </label>
            <button className="btn-primary btn-block" type="submit" style={{ background: brandColor, borderColor: brandColor }}>
              Gerar Pix de {formatBRL(link.amount_cents)}
            </button>
          </form>
        </div>
      </div>
      <PixelScripts pixels={pixels} />
    </div>
  );
}
