import { notFound } from 'next/navigation';
import QRCode from 'qrcode';
import type { CSSProperties } from 'react';
import { db } from '@/lib/db';
import { getCheckoutSettings } from '@/lib/domain/checkout';
import { getPaymentPublic } from '@/lib/domain/payments';
import { CopyButton, StatusPoller } from '@/components/client-ui';
import { PixelScripts, loadPixels } from '@/components/pixels';
import { formatBRL, formatDateTime } from '@/lib/util';
import type { MerchantRow } from '@/lib/types';

export const dynamic = 'force-dynamic';

export const metadata = { robots: { index: false, follow: false } };

const STATUS_TEXT: Record<string, { label: string; cls: string; help: string }> = {
  pending: { label: 'Aguardando pagamento', cls: 'badge-warn', help: 'Escaneie o QR Code ou copie o código no app do seu banco.' },
  paid: { label: 'Pagamento confirmado', cls: 'badge-success', help: 'Obrigado! Seu pagamento foi recebido.' },
  expired: { label: 'Cobrança expirada', cls: 'badge-danger', help: 'Este código de pagamento venceu. Solicite um novo ao vendedor.' },
  refunded: { label: 'Pagamento estornado', cls: 'badge-danger', help: 'Este pagamento foi devolvido ao comprador.' },
};

export default async function CheckoutPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const payment = await getPaymentPublic(id);
  if (!payment) notFound();

  const merchant = await db().first<MerchantRow>('SELECT * FROM merchants WHERE id = ?', [payment.merchant_id]);
  const custom = payment.payment_link_id ? await getCheckoutSettings(payment.payment_link_id) : null;
  const brandColor = custom?.accent_color ?? merchant?.brand_color ?? '#ff7a00';
  const brandName = merchant?.brand_name ?? 'Loja';
  const status = STATUS_TEXT[payment.status] ?? STATUS_TEXT.pending;
  const pixels = await loadPixels(payment.merchant_id);
  const qr = payment.status === 'pending' ? await QRCode.toString(payment.pix_code, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }) : null;

  return (
    <div className="public" style={{ '--orange': brandColor } as CSSProperties}>
      <div className="public-card">
        <div className="card" style={{ padding: 28 }}>
          <div className="spread" style={{ marginBottom: 18 }}>
            <div className="brand-head" style={{ marginBottom: 0 }}>
              <div className="brand-mark" style={{ background: brandColor }}>
                {merchant?.brand_logo_url ? <img src={merchant.brand_logo_url} alt="" /> : brandName.slice(0, 1).toUpperCase()}
              </div>
              <div>
                <strong>{brandName}</strong>
                <div className="small muted">{payment.description ?? 'Pagamento'}</div>
              </div>
            </div>
            <span className={`badge status-pill ${status.cls}`}>{status.label}</span>
          </div>

          {custom?.headline ? <h1 style={{ fontSize: 22, margin: '0 0 6px' }}>{custom.headline}</h1> : null}
          <div className="amount-big" style={{ color: brandColor }}>{formatBRL(payment.amount_cents)}</div>
          <p>{status.help}</p>
          {custom?.message && payment.status === 'pending' ? <p className="small muted">{custom.message}</p> : null}

          {qr ? (
            <div className="pix-box" style={{ marginTop: 18 }}>
              <div className="qr" dangerouslySetInnerHTML={{ __html: qr }} aria-label="QR Code Pix" />
              <div>
                <div className="small muted" style={{ marginBottom: 6 }}>Pix copia e cola</div>
                <div className="code">{payment.pix_code}</div>
                <div className="row" style={{ marginTop: 12 }}>
                  <CopyButton text={payment.pix_code} label="Copiar código Pix" className="btn btn-primary" />
                </div>
                <p className="small" style={{ marginTop: 12 }}>
                  Válido até {formatDateTime(payment.expires_at)}.
                </p>
                <StatusPoller active />
              </div>
            </div>
          ) : null}

          {payment.status === 'paid' ? (
            <div className="alert-ok" style={{ marginTop: 18 }}>
              Pago em {formatDateTime(payment.paid_at)}.
              {custom?.success_message ? <div style={{ marginTop: 6 }}>{custom.success_message}</div> : null}
            </div>
          ) : null}

          <hr />
          <div className="small muted">
            Comprador: {payment.customer_name}
            {payment.customer_email ? ` · ${payment.customer_email}` : ''}
          </div>
        </div>
        <p className="small center" style={{ marginTop: 14 }}>Pagamento processado com segurança via Pix.</p>
      </div>
      <PixelScripts
        pixels={pixels}
        purchase={payment.status === 'paid' ? { orderId: payment.id, valueCents: payment.amount_cents } : undefined}
      />
    </div>
  );
}
