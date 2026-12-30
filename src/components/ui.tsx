import { formatBRL } from '@/lib/util';
import type { MerchantStatus, PaymentStatus, WithdrawalStatus } from '@/lib/types';

export const PAYMENT_LABELS: Record<PaymentStatus, string> = {
  pending: 'Aguardando Pix',
  paid: 'Pago',
  expired: 'Expirado',
  refunded: 'Reembolsado',
};

export const WITHDRAWAL_LABELS: Record<WithdrawalStatus, string> = {
  requested: 'Em análise',
  approved: 'Aprovado',
  paid: 'Pago',
  rejected: 'Rejeitado',
};

export const MERCHANT_LABELS: Record<MerchantStatus, string> = {
  incomplete: 'Cadastro incompleto',
  under_review: 'Em análise',
  approved: 'Aprovado',
  rejected: 'Rejeitado',
  suspended: 'Suspenso',
};

const PAYMENT_CLASS: Record<PaymentStatus, string> = {
  pending: 'badge-warn',
  paid: 'badge-success',
  expired: '',
  refunded: 'badge-danger',
};

export function PaymentBadge({ status }: { status: PaymentStatus }) {
  return <span className={`badge ${PAYMENT_CLASS[status]}`}>{PAYMENT_LABELS[status]}</span>;
}

export function WithdrawalBadge({ status }: { status: WithdrawalStatus }) {
  const cls = status === 'paid' || status === 'approved' ? 'badge-success' : status === 'rejected' ? 'badge-danger' : 'badge-warn';
  return <span className={`badge ${cls}`}>{WITHDRAWAL_LABELS[status]}</span>;
}

/** Rótulos vistos pelo seller. */
export const SELLER_STATUS_LABELS: Record<MerchantStatus, string> = {
  incomplete: 'Cadastro incompleto',
  under_review: 'Em análise',
  approved: 'Usuário ativo',
  rejected: 'Rejeitado',
  suspended: 'Suspenso',
};

/** Rótulos vistos pela equipe Athenys Pay. */
export const ADMIN_STATUS_LABELS: Record<MerchantStatus, string> = {
  incomplete: 'Cadastro incompleto',
  under_review: 'Para aprovar',
  approved: 'Seller ativo',
  rejected: 'Rejeitado',
  suspended: 'Bloqueado',
};

export function MerchantBadge({ status, seller = false }: { status: MerchantStatus; seller?: boolean }) {
  const cls =
    status === 'approved' ? 'badge-success' : status === 'rejected' || status === 'suspended' ? 'badge-danger' : status === 'under_review' ? 'badge-warn' : '';
  const label = seller ? SELLER_STATUS_LABELS[status] : ADMIN_STATUS_LABELS[status];
  return <span className={`badge ${cls}`}>{label}</span>;
}

/** Mensagens de retorno vindas de ?ok= ou ?erro= após uma ação. */
export function Flash({ ok, erro }: { ok?: string; erro?: string }) {
  if (!ok && !erro) return null;
  return ok ? <div className="alert-ok">{ok}</div> : <div className="alert-error">{erro}</div>;
}

export function Kpi({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="card">
      <div className="kpi-label">{label}</div>
      <div className="kpi">{value}</div>
      {sub ? <div className="kpi-sub">{sub}</div> : null}
    </div>
  );
}

export function Money({ cents }: { cents: number }) {
  return <>{formatBRL(cents)}</>;
}

export function Bars({ data }: { data: { label: string; cents: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.cents));
  return (
    <div className="bars" role="img" aria-label="Vendas por dia">
      {data.map((d) => (
        <div className="bar-col" key={d.label}>
          <span className="bar-value">{d.cents ? formatBRL(d.cents).replace(',00', '') : ''}</span>
          <div className="bar" style={{ height: `${Math.max(3, (d.cents / max) * 100)}%` }} />
          <span className="bar-label">{d.label}</span>
        </div>
      ))}
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function PageHead({ title, description, actions }: { title: string; description?: string; actions?: React.ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      {actions ? <div className="row">{actions}</div> : null}
    </div>
  );
}
