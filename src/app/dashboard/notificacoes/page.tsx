import { requireMerchant } from '@/lib/auth';
import { getNotificationSettings, listOutbox, outboxCounts } from '@/lib/domain/notifications';
import { emailProviderStatus } from '@/lib/email';
import { Empty, Flash, Kpi, PageHead } from '@/components/ui';
import { formatDateTime } from '@/lib/util';
import { saveNotificationsAction } from './actions';
import { pushConfig } from '@/lib/domain/push';
import { PushToggle } from '@/components/push-toggle';
import { SaleSoundControls } from '@/components/sale-alerts';
import { canOperate } from '@/lib/domain/users';

export const dynamic = 'force-dynamic';

const STATUS_LABEL: Record<string, { label: string; cls: string }> = {
  queued: { label: 'Na fila', cls: 'badge-warn' },
  sent: { label: 'Enviado', cls: 'badge-success' },
  failed: { label: 'Falhou', cls: 'badge-danger' },
};

const KIND_LABEL: Record<string, string> = { payment_paid: 'Pagamento confirmado', payment_expired: 'Pix vencido' };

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
      <PageHead title="Notificações" description="Avisos no app e e-mails enviados ao comprador após eventos de cobrança." />
      <Flash ok={sp.ok} erro={sp.erro} />

      <div className="card" style={{ marginBottom: 16 }}>
        <h2>Notificações no app</h2>
        <p className="small">Receba um aviso no celular ou computador com o app Athenys Pay instalado:</p>
        <ul className="small" style={{ margin: '6px 0 14px', paddingLeft: 18 }}>
          <li><b>Venda aprovada!</b> · Valor: R$ 97,00</li>
          <li><b>Venda pendente</b> · Pix gerado · Valor: R$ 97,00</li>
          <li><b>Saque solicitado</b>, <b>Saque aprovado</b>, <b>Saque realizado</b> e <b>Saque recusado</b> · Valor do saque</li>
        </ul>
        <PushToggle publicKey={push.publicKey} configured={push.configured} />
        <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
          <SaleSoundControls />
          <p className="small muted" style={{ margin: '6px 0 0' }}>
            Com o painel aberto, cada venda, Pix gerado e saque aparece no canto da tela. Todos os avisos tocam o mesmo som de venda. O navegador só libera o som depois de um clique na página: se aparecer o aviso “Ativar o som dos avisos”, clique nele uma vez. No celular, a notificação usa o som padrão do aparelho: o navegador
            não deixa sites trocarem esse som.
          </p>
        </div>
      </div>

      {!provider.configured ? (
        <div className="card" style={{ borderColor: 'var(--orange)', marginBottom: 16 }}>
          <h2>Envio de e-mail não configurado</h2>
          <p className="small">
            Os e-mails são registrados e ficam na fila até o provedor ser configurado. Defina <code>RESEND_API_KEY</code> e{' '}
            <code>EMAIL_FROM</code> (remetente de um domínio verificado) nas variáveis de ambiente da Vercel.
          </p>
        </div>
      ) : null}

      <div className="grid grid-3">
        <Kpi label="Na fila" value={String(counts.queued)} sub={provider.configured ? 'Envio a cada execução do cron' : 'Aguardando provedor'} />
        <Kpi label="Enviados" value={String(counts.sent)} sub="Entregues ao provedor" />
        <Kpi label="Falharam" value={String(counts.failed)} sub="Após 5 tentativas" />
      </div>

      <div className="grid grid-2 section">
        <div className="card">
          <h2>Quando enviar</h2>
          <form action={saveNotificationsAction} className="stack">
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
                    {r.last_error ? ` · ${r.last_error}` : ''}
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
