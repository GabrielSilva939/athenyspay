import Link from 'next/link';
import type { ProgressStep } from '@/lib/domain/profile';

const TITLES: Record<string, string> = {
  incomplete: 'Cadastro incompleto',
  under_review: 'Cadastro em análise',
  rejected: 'Cadastro reprovado',
  suspended: 'Conta suspensa',
};

/**
 * Andamento do cadastro em forma de esteira: as etapas ficam numa linha,
 * e o trecho até a etapa atual corre devagar, mostrando o que está em andamento.
 */
export function AccountTrack({ status, steps, reason }: { status: string; steps: ProgressStep[]; reason?: string | null }) {
  const current = steps.findIndex((s) => s.state === 'current' || s.state === 'rejected');
  const at = current === -1 ? steps.length - 1 : current;
  const now = steps[at];
  const fill = (at / (steps.length - 1)) * 100;
  const canEdit = status === 'incomplete' || status === 'rejected';
  const blocked = status === 'rejected' || status === 'suspended';
  return (
    <section className={`acct${blocked ? ' acct-blocked' : ''}`} aria-label="Andamento do cadastro">
      <div className="acct-head">
        <div>
          <div className="acct-eyebrow">Status da conta<span> · cobranças e saques liberados após a aprovação</span></div>
          <div className="acct-title">{TITLES[status] ?? 'Cadastro'}</div>
          <p className="acct-detail">{status === 'suspended' && reason ? reason : now?.detail}</p>
        </div>
        {canEdit ? (
          <Link className="acct-cta" href="/dashboard/cadastro">
            {status === 'rejected' ? 'Corrigir cadastro' : 'Continuar cadastro'}
          </Link>
        ) : null}
      </div>
      <ol className="acct-track" style={{ '--fill': `${fill}%` } as React.CSSProperties}>
        <li className="acct-rail" aria-hidden>
          <span className="acct-done" />
          <span className="acct-belt" />
        </li>
        {steps.map((s, i) => (
          <li key={s.label} className={`acct-step is-${s.state}${i === at ? ' is-at' : ''}`}>
            <span className="acct-dot" aria-hidden />
            <span className="acct-label">{s.label}</span>
          </li>
        ))}
      </ol>
      <p className="acct-now">Etapa {at + 1} de {steps.length} · {now?.label}</p>
    </section>
  );
}
