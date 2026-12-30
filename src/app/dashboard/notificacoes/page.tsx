import { requireMerchant } from '@/lib/auth';
import { getNotificationSettings, listOutbox, outboxCounts } from '@/lib/domain/notifications';
import { emailErrorLabel, emailProviderStatus } from '@/lib/email';
import { Empty, Flash, Kpi, PageHead } from '@/components/ui';
import { formatDateTime } from '@/lib/util';
import { saveNotificationsAction } from './actions';
import { pushConfig } from '@/lib/domain/push';
import { PushToggle } from '@/components/push-toggle';
import { canOperate } from '@/lib/domain/users';

export const dynamic = 'force-dynamic';

const STATUS_LABEL: Record<string, { label: string; cls: string }> = {
  queued: { label: 'Na fila', cls: 'badge-warn' },
  sent: { label: 'Enviado', cls: 'badge-success' },
  failed: { label: 'Falhou', cls: 'badge-danger' },
};

const KIND_LABEL: Record<string, string> = { access_granted: 'Acesso ao produto', access_invite: 'Convite para a área de membros', payment_paid: 'Pagamento confirmado', payment_expired: 'Pix vencido' };

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const { merchant } = await requireMerchant();
  const sp = await searchParams;
  const [settings, rows, counts] = await Promise.all([
    getNotificationSettings(merchant.id),
    listOutbox(merchant.id, 50),
    outboxCounts(merchant.id),
  ]);
  const provider = emailProviderStatus();
  const push = pushConfig();

  return (
    <>
      <PageHead title="Notificações" description="Avisos para você e e-mails para o comprador." />
      <Flash ok={sp.ok} erro={sp.erro} />

      <PushToggle publicKey={push.publicKey} configured={push.configured} />

      {!provider.configured ? (
        <div className="card" style={{ borderColor: 'var(--orange)', marginBottom: 16 }}>
          <h2>O envio de e-mails está sendo ativado pela Athenys</h2>
          <p className="small">Você não precisa fazer nada. Até lá, os e-mails ficam guardados na fila e saem sozinhos assim que o envio começar. O comprador já vê o botão de acesso na tela do pedido.</p>
        </div>
      ) : null}

      <div className="grid grid-3">
        <Kpi label="Na fila" value={String(counts.queued)} sub={provider.configured ? 'Saem em instantes' : 'Aguardando a ativação do envio'} />
        <Kpi label="Enviados" value={String(counts.sent)} sub="Entregues ao provedor" />
        <Kpi label="Falharam" value={String(counts.failed)} sub="Após 5 tentativas" />
      </div>

      <div className="grid grid-2 section">
        <div className="card">
          <h2>Quando enviar</h2>
          <form action={saveNotificationsAction} className="stack">
            <label className="check">
              <input type="checkbox" checked disabled readOnly /> Acesso ao produto digital
              <span className="small muted"> — sempre enviado, na hora em que o Pix é pago</span>
            </label>
            <label className="check">
              <input type="checkbox" name="email_paid" defaultChecked={settings.emailPaid} /> Pagamento confirmado
              <span className="small muted"> — recibo para o comprador</span>
            </label>
            <label className="check">
              <input type="checkbox" name="email_expired" defaultChecked={settings.emailExpired} /> Pix vencido
              <span className="small muted"> — avisa que o código expirou</span>
            </label>
            <p className="small muted">Só são enviados e-mails para compradores que informaram endereço.</p>
            <button className="btn-primary" type="submit" disabled={!canOperate(merchant)}>Salvar preferências</button>
          </form>
        </div>

        <div className="card">
          <h2>Últimos envios</h2>
          {rows.length === 0 ? (
            <Empty>Nenhum e-mail registrado ainda.</Empty>
          ) : (
            rows.map((r) => (
              <div className="list-item" key={r.id}>
                <div style={{ minWidth: 0 }}>
                  <strong>{KIND_LABEL[r.kind] ?? r.kind}</strong>
                  <div className="small muted" style={{ wordBreak: 'break-all' }}>{r.to_email}</div>
                  <div className="small muted">
                    {formatDateTime(r.created_at)}
                    {r.status !== 'sent' && r.last_error ? ` · ${emailErrorLabel(r.last_error)}` : ''}
                  </div>
                </div>
                <span className={`badge ${STATUS_LABEL[r.status]?.cls ?? ''}`}>{STATUS_LABEL[r.status]?.label ?? r.status}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </>
  );
}
