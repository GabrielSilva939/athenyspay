import Link from 'next/link';
import { resendAccessAction } from '@/app/dashboard/actions';
import { emailErrorLabel, emailProviderStatus } from '@/lib/email';
import type { DeliveryState } from '@/lib/domain/delivery';
import type { PaymentRow } from '@/lib/types';
import { formatDateTime } from '@/lib/util';
import { SubmitButton } from './client-ui';

/** Entrega do produto digital na cobrança: situação do e-mail de acesso e reenvio, com troca de endereço. */
export function DeliveryPanel({ payment, state }: { payment: PaymentRow; state: DeliveryState }) {
  const last = state.emails.find((e) => e.kind === 'access_granted');
  const status = !last
    ? { cls: '', label: 'Não enviado', text: 'Esta venda ainda não teve e-mail de acesso.' }
    : last.status === 'sent'
      ? { cls: 'badge-success', label: 'Enviado', text: `Para ${last.to_email} em ${formatDateTime(last.sent_at)}.` }
      : last.status === 'failed'
        ? { cls: 'badge-danger', label: 'Não enviado', text: `${emailErrorLabel(last.last_error) ?? 'O envio falhou'}. Confira o endereço e reenvie.` }
        : { cls: 'badge-warn', label: 'Na fila', text: emailProviderStatus().configured ? 'Sai em instantes.' : 'Sai assim que a Athenys ativar o envio de e-mails. O comprador já tem o botão na tela do pedido.' };
  return (
    <section>
      <div className="spread"><h2>Entrega ao comprador</h2><span className={`badge ${status.cls}`}>{status.label}</span></div>
      <p className="small muted">
        {state.members ? 'Acesso à área de membros. ' : 'Link de acesso do produto. '}{status.text}
        {state.members && state.product ? <> <Link href={`/dashboard/produtos/${state.product.id}/membros/alunos?q=${encodeURIComponent(payment.customer_email ?? '')}`}>Ver aluno</Link></> : null}
      </p>
      <form action={resendAccessAction} className="dl-form">
        <input type="hidden" name="id" value={payment.id} />
        <label>E-mail do comprador<input name="email" type="email" required maxLength={200} defaultValue={payment.customer_email ?? ''} /></label>
        <SubmitButton className="btn" pendingLabel="Enviando…">{last ? 'Reenviar acesso' : 'Enviar acesso'}</SubmitButton>
      </form>
    </section>
  );
}
