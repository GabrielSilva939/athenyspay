import Link from 'next/link';
import { notFound } from 'next/navigation';
import QRCode from 'qrcode';
import { requireMerchant } from '@/lib/auth';
import { getPaymentForMerchant } from '@/lib/domain/payments';
import { getPaymentTimeline } from '@/lib/domain/timeline';
import { simulationEnabled } from '@/lib/domain/settings';
import { CopyButton, StatusPoller } from '@/components/client-ui';
import { Flash, Money, PageHead, PaymentBadge } from '@/components/ui';
import { formatDateTime, maskDocument } from '@/lib/util';
import { simulatePaymentAction, refundAction } from '../../actions';
import type { PaymentRow } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function PaymentDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; erro?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { merchant } = await requireMerchant();
  const p = await getPaymentForMerchant(merchant.id, id);
  if (!p) notFound();

  const payment = p as PaymentRow;
  const qr = payment.status === 'pending' ? await QRCode.toString(payment.pix_code, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }) : null;
  const timeline = await getPaymentTimeline(merchant.id, payment.id);
  const canSimulate = payment.status === 'pending' && simulationEnabled();

  return (
    <>
      <PageHead
        title={payment.customer_name}
        description={`Cobrança ${payment.id}`}
        actions={
          <>
            <PaymentBadge status={payment.status} />
            <Link className="btn btn-sm" href="/dashboard/cobrancas">
              Voltar
            </Link>
          </>
        }
      />
      <Flash ok={sp.ok} erro={sp.erro} />

      <div className="grid grid-2">
        <div className="card">
          <h2>Dados da cobrança</h2>
          <table>
            <tbody>
              <tr><th>Valor</th><td className="right"><Money cents={payment.amount_cents} /></td></tr>
              <tr><th>Taxa</th><td className="right muted"><Money cents={payment.fee_cents} /></td></tr>
              <tr><th>Líquido</th><td className="right"><Money cents={payment.amount_cents - payment.fee_cents} /></td></tr>
              <tr><th>Descrição</th><td className="right">{payment.description ?? '—'}</td></tr>
              <tr><th>E-mail</th><td className="right">{payment.customer_email ?? '—'}</td></tr>
              <tr><th>Documento</th><td className="right">{maskDocument(payment.customer_document)}</td></tr>
              <tr><th>Criada em</th><td className="right">{formatDateTime(payment.created_at)}</td></tr>
              <tr><th>{payment.status === 'pending' ? 'Expira em' : 'Pago em'}</th><td className="right">{formatDateTime(payment.status === 'pending' ? payment.expires_at : payment.paid_at)}</td></tr>
              {payment.refunded_at ? <tr><th>Reembolsada em</th><td className="right">{formatDateTime(payment.refunded_at)}</td></tr> : null}
              <tr><th>TXID</th><td className="right mono">{payment.pix_txid}</td></tr>
            </tbody>
          </table>

          <hr />
          <div className="row">
            {canSimulate ? (
              <form action={simulatePaymentAction}>
                <input type="hidden" name="id" value={payment.id} />
                <button className="btn-primary" type="submit">Simular pagamento Pix</button>
              </form>
            ) : null}
            {payment.status === 'paid' ? (
              <form action={refundAction}>
                <input type="hidden" name="id" value={payment.id} />
                <button className="btn-danger" type="submit">Reembolsar</button>
              </form>
            ) : null}
            <StatusPoller active={payment.status === 'pending'} />
          </div>
          {canSimulate ? <p className="small" style={{ marginTop: 10 }}>Simulação disponível apenas em ambiente de testes.</p> : null}
        </div>

        <div className="card">
          <h2>Pagamento Pix</h2>
          {qr ? (
            <div className="pix-box">
              <div className="qr" dangerouslySetInnerHTML={{ __html: qr }} aria-label="QR Code Pix" />
              <div>
                <p>Peça ao cliente para escanear o QR Code ou colar o código abaixo no app do banco.</p>
                <div className="code">{payment.pix_code}</div>
                <div className="row" style={{ marginTop: 10 }}>
                  <CopyButton text={payment.pix_code} label="Copiar código Pix" className="btn btn-primary btn-sm" />
                  <Link className="btn btn-sm" href={`/pay/${payment.id}`} target="_blank">Abrir checkout do cliente</Link>
                </div>
              </div>
            </div>
          ) : (
            <p>
              {payment.status === 'paid'
                ? 'Esta cobrança foi paga. O QR Code não é mais necessário.'
                : payment.status === 'expired'
                  ? 'Esta cobrança expirou. Crie uma nova cobrança para o cliente.'
                  : 'Esta cobrança foi reembolsada.'}
            </p>
          )}
        </div>
      </div>

      <div className="card section">
        <h2>Linha do tempo</h2>
        {timeline.length === 0 ? (
          <p>Sem eventos registrados.</p>
        ) : (
          <ol className="timeline">
            {timeline.map((t, i) => (
              <li key={`${t.source}-${t.at}-${i}`} className={`tl-item tl-${t.tone}`}>
                <div className="tl-dot" aria-hidden="true" />
                <div className="tl-body">
                  <div className="spread">
                    <strong>{t.title}</strong>
                    <span className="small muted">{formatDateTime(t.at)}</span>
                  </div>
                  {t.detail ? <div className="small muted" style={{ wordBreak: 'break-word' }}>{t.detail}</div> : null}
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </>
  );
}
