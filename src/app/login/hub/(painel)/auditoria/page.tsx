import Link from 'next/link';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { HUB } from '@/lib/domain/hub';
import { Seg } from '@/components/seg';
import { Empty, PageHead } from '@/components/ui';
import { formatBRL, formatDateTime } from '@/lib/util';

export const dynamic = 'force-dynamic';

interface Row { id: string; merchant_id: string | null; actor_type: string; actor_name: string | null; action: string; target: string | null; details: string | null; created_at: string; brand_name: string | null }

const ACTIONS: Record<string, string> = {
  'merchant.registered': 'Conta criada', 'merchant.submitted_for_review': 'Cadastro enviado para análise', 'merchant.approve': 'Cadastro aprovado', 'merchant.reject': 'Cadastro recusado',
  'merchant.fix_requested': 'Correção pedida ao seller', 'merchant.rejected_by_document': 'Cadastro recusado por documento', 'merchant.suspend': 'Conta bloqueada', 'merchant.reactivate': 'Conta liberada', 'merchant.closed': 'Conta excluída', 'merchant.reopened': 'Conta restaurada',
  'merchant.fees_updated': 'Taxa alterada', 'merchant.terms_updated': 'Taxa alterada', 'merchant.profile_updated': 'Dados alterados', 'merchant.branding_updated': 'Marca alterada', 'settings.default_fee': 'Taxa das contas novas alterada', 'settings.updated': 'Configurações alteradas',
  'kyc.uploaded': 'Documento enviado', 'kyc.link_created': 'QR Code para fotos gerado', 'kyc.approve': 'Documento aprovado', 'kyc.reject': 'Documento recusado', 'kyc.approved': 'Documento aprovado', 'kyc.rejected': 'Documento recusado',
  'withdrawal.requested': 'Saque pedido', 'withdrawal.approved': 'Saque aprovado', 'withdrawal.paid': 'Saque pago', 'withdrawal.rejected': 'Saque recusado', 'push.preview': 'Avisos de exemplo enviados', 'withdrawal_min.changed': 'Saque mínimo mudado', 'payouts.manual_on': 'Pedidos de saque liberados', 'payouts.manual_off': 'Pedidos de saque pausados',
  'payment.created': 'Cobrança criada', 'payment.paid': 'Venda paga', 'payment.expired': 'Cobrança vencida', 'payment.refunded': 'Venda reembolsada', 'payment.dispute': 'Contestação', 'payment.recovered': 'Venda recuperada', 'payment.amount_mismatch': 'Pix pago com valor diferente', 'provider.check_failed': 'Conferência de Pix com falha',
  'pix_route.changed': 'Ordem das adquirentes alterada', 'pix_ab.started': 'Teste A/B começou', 'pix_ab.ended': 'Teste A/B encerrado', 'provider.charge_failed': 'Adquirente recusou uma venda', 'pix_route.enabled': 'Adquirente ligada', 'pix_route.disabled': 'Adquirente desligada',
  'admin.owner_set': 'Conta principal ativada', 'admin.link_convite': 'Convite criado', 'admin.link_aparelho': 'Link para liberar aparelho criado', 'admin.invite_used': 'Convite usado', 'admin.visit_blocked': 'Visita bloqueada no /hub', 'admin.visit_unblocked': 'Visita desbloqueada no /hub', 'admin.device_added': 'Aparelho liberado', 'admin.device_removed': 'Aparelho retirado', 'admin.created': 'Acesso criado', 'admin.deleted': 'Acesso excluído', 'admin.restricted': 'Acesso restringido', 'admin.unrestricted': 'Acesso liberado', 'admin.app_linked': 'Celular ligado à conta', 'admin.app_reset': 'Celular desligado da conta',
  'admin.backup_codes': 'Códigos reserva novos', 'admin.session_ended': 'Sessão encerrada', 'data.encrypted': 'Dados criptografados', 'support.closed': 'Conversa de suporte resolvida', 'support.reopened': 'Conversa de suporte reaberta',
  'account.password_changed': 'Senha alterada', 'account.password_reset': 'Senha nova pelo e-mail', 'account.password_reset_requested': 'Senha nova pedida', 'account.name_changed': 'Nome alterado',
  'api_key.created': 'Chave de API criada', 'api_key.revoked': 'Chave de API cancelada', 'webhook.created': 'Webhook criado', 'webhook.deactivated': 'Webhook desligado', 'product.created': 'Produto criado', 'product.updated': 'Produto alterado',
  'payment_link.created': 'Link criado', 'payment_link.deleted': 'Link excluído', 'team.member_added': 'Pessoa entrou na equipe da loja', 'team.member_removed': 'Pessoa saiu da equipe da loja',
};

const VIEWS = [['', 'Equipe Athenys'], ['sellers', 'Sellers'], ['tudo', 'Tudo']] as const;

/** Só os detalhes que ajudam a entender o que mudou. */
function explain(raw: string | null): string {
  if (!raw) return '';
  try {
    const d = JSON.parse(raw) as Record<string, unknown>;
    const bps = d.feeBps ?? d.bps;
    const fixed = d.fixedFeeCents ?? d.fixedCents ?? d.fixed;
    const amount = d.amountCents ?? d.amount_cents;
    return [
      typeof bps === 'number' ? `${(bps / 100).toFixed(2).replace('.', ',')}%${typeof fixed === 'number' ? ` + ${formatBRL(fixed)}` : ''}` : '',
      typeof amount === 'number' ? formatBRL(amount) : '',
      typeof d.reason === 'string' ? d.reason : '',
      typeof d.note === 'string' ? d.note : '',
      typeof d.email === 'string' ? d.email : '',
    ].filter(Boolean).join(' · ');
  } catch {
    return '';
  }
}

export default async function HubHistory({ searchParams }: { searchParams: Promise<{ ver?: string }> }) {
  await requireAdmin();
  const { ver } = await searchParams;
  const view = VIEWS.find(([v]) => v === ver)?.[0] ?? '';
  const rows = await db().all<Row>(
    `SELECT a.*, m.brand_name, u.name AS actor_name FROM audit_logs a LEFT JOIN merchants m ON m.id = a.merchant_id LEFT JOIN users u ON u.id = a.actor_id
      ${view === '' ? `WHERE a.actor_type = 'admin'` : view === 'sellers' ? `WHERE a.actor_type <> 'admin'` : ''} ORDER BY a.created_at DESC LIMIT 200`,
  );
  return (
    <>
      <PageHead title="Histórico" description="O que mudou, quem mudou e quando." />
      <div className="hub-tools"><Seg as="nav" aria-label="De quem">{VIEWS.map(([v, label]) => <Link key={v} href={`${HUB}/auditoria${v ? `?ver=${v}` : ''}`} className={v === view ? 'on' : ''}>{label}</Link>)}</Seg></div>
      {rows.length ? (
        <div className="table-wrap">
          <table className="hub-table">
            <thead><tr><th>Quando</th><th>O que aconteceu</th><th>Seller</th><th>Quem</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{formatDateTime(r.created_at)}</td>
                  <td>{ACTIONS[r.action] ?? r.action}<small>{explain(r.details)}</small></td>
                  <td>{r.merchant_id && r.brand_name ? <Link href={`${HUB}/sellers/${r.merchant_id}`}>{r.brand_name}</Link> : ''}</td>
                  <td>{r.actor_name ?? (r.actor_type === 'merchant' ? 'Seller' : r.actor_type === 'admin' ? 'Equipe' : 'Sistema')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <Empty>Nada registrado ainda.</Empty>}
    </>
  );
}
