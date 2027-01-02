import Form from 'next/form';
import Link from 'next/link';
import { withdrawalFee } from '@/lib/domain/withdrawal-fee';
import { requireMerchant } from '@/lib/auth';
import { getAvailableBalanceCents, heldCents, ledgerStatement, pendingIncomingCents, withdrawalsOpen, type LedgerFilter } from '@/lib/domain/ledger';
import { getSettings } from '@/lib/domain/settings';
import { SubmitButton } from '@/components/client-ui';
import { db } from '@/lib/db';
import { requestWithdrawalAction } from '../actions';
import { Empty, Flash, Kpi, Money, PageHead, WithdrawalBadge } from '@/components/ui';
import { formatBRL, formatDateTime, parseDateParam } from '@/lib/util';
import type { WithdrawalRow } from '@/lib/types';

export const dynamic = 'force-dynamic';

const LEDGER_LABELS: Record<string, string> = {
  payment: 'Venda Pix',
  fee: 'Taxa',
  refund: 'Reembolso',
  withdrawal_hold: 'Saque solicitado (retido)',
  withdrawal_release: 'Saque devolvido',
  adjustment: 'Ajuste',
};

const LEDGER_OPTIONS = [
  { value: '', label: 'Todas as movimentações' },
  { value: 'payment', label: 'Vendas Pix' },
  { value: 'fee', label: 'Taxas' },
  { value: 'refund', label: 'Reembolsos' },
  { value: 'withdrawal_hold', label: 'Saques solicitados' },
  { value: 'withdrawal_release', label: 'Saques devolvidos' },
  { value: 'adjustment', label: 'Ajustes' },
];

function statementRange(de?: string, ate?: string): Pick<LedgerFilter, 'createdFrom' | 'createdTo'> {
  const out: Pick<LedgerFilter, 'createdFrom' | 'createdTo'> = {};
  try {
    if (de && /^\d{4}-\d{2}-\d{2}$/.test(de)) out.createdFrom = parseDateParam(de, 'de', false);
    if (ate && /^\d{4}-\d{2}-\d{2}$/.test(ate)) out.createdTo = parseDateParam(ate, 'ate', true);
  } catch {
    /* datas inválidas são ignoradas */
  }
  return out;
}

export default async function FinancePage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; erro?: string; tipo?: string; de?: string; ate?: string }>;
}) {
  const { merchant } = await requireMerchant();
  const sp = await searchParams;
  const type = (LEDGER_OPTIONS.map((o) => o.value).find((v) => v && v === sp.tipo) ?? '') as LedgerFilter['type'];
  // Consultas independentes: em paralelo, para não somar a latência de cada ida ao banco.
  const [balance, held, withdrawals, statement, incoming, fee, { withdrawalMinCents: min }, open] = await Promise.all([
    getAvailableBalanceCents(merchant.id),
    heldCents(merchant.id),
    db().all<WithdrawalRow>('SELECT * FROM withdrawals WHERE merchant_id = ? ORDER BY created_at DESC LIMIT 50', [merchant.id]),
    ledgerStatement({ merchantId: merchant.id, type, ...statementRange(sp.de, sp.ate), limit: 100 }),
    pendingIncomingCents(merchant.id),
    withdrawalFee(merchant.id),
    getSettings(),
    withdrawalsOpen(),
  ]);
  const inReview = withdrawals.filter((w) => w.status === 'requested' || w.status === 'approved').reduce((a, w) => a + w.amount_cents, 0);
  const filtered = Boolean(type || sp.de || sp.ate);
  // O que ainda falta para sacar, dito antes de a pessoa tentar.
  const max = balance - fee.cents;
  const blocked = merchant.status !== 'approved' ? 'O saque abre quando o seu cadastro for aprovado.'
    : !open ? 'Os saques estão pausados no momento. O seu saldo continua guardado.'
    : max < min ? `${fee.cents ? `Para sacar, você precisa de ${formatBRL(min + fee.cents)} de saldo: ${formatBRL(min)} do saque mínimo mais ${formatBRL(fee.cents)} de taxa.` : `O saque mínimo é ${formatBRL(min)}.`} Faltam ${formatBRL(min - max)}.`
    : null;

  return (
    <>
      <PageHead title="Financeiro" description="Saldo disponível, saques e extrato de lançamentos." />
      <Flash ok={sp.ok} erro={sp.erro} />

      <div className="grid grid-4">
        <Kpi label="Saldo disponível" value={formatBRL(balance)} sub={held > 0 ? `Pronto para saque · ${formatBRL(held)} em prazo de liberação` : 'Pronto para saque'} />
        <Kpi label="Em análise" value={formatBRL(inReview)} sub="Saques aguardando aprovação" />
        <Kpi label="A receber (previsão)" value={formatBRL(incoming)} sub="Cobranças pendentes, líquido de taxa" />
        <Kpi label="Chave Pix para saque" value={merchant.withdrawal_pix_key ? 'Configurada' : 'Pendente'} sub={merchant.withdrawal_pix_key ?? 'Preencha em Cadastro'} />
      </div>

      <div className="grid grid-2 section">
        <div className="card">
          <h2>Solicitar saque</h2>
          {blocked ? <p role="status">{blocked}</p> : (
            <form action={requestWithdrawalAction}>
              <label>
                Quanto você quer sacar? (R$)
                <input name="amount" required inputMode="decimal" placeholder={(min / 100).toFixed(2).replace('.', ',')} />
                <small>De {formatBRL(min)} até {formatBRL(max)}</small>
              </label>
              <label>
                Para qual chave Pix?
                <input name="pix_key" required maxLength={77} defaultValue={merchant.withdrawal_pix_key ?? ''} />
              </label>
              <SubmitButton className="btn-primary" pendingLabel="Enviando…">Solicitar saque</SubmitButton>
            </form>
          )}
          <p className="small muted" style={{ marginTop: 12 }}>{fee.cents ? `Taxa de ${formatBRL(fee.cents)} por saque, debitada além do valor.` : 'Saque sem taxa.'} Se o pedido for recusado, tudo volta para o saldo.</p>
        </div>

        <div className="card">
          <h2>Saques</h2>
          {withdrawals.length === 0 ? (
            <Empty>Nenhum saque solicitado.</Empty>
          ) : (
            withdrawals.slice(0, 8).map((w) => (
              <div className="list-item" key={w.id}>
                <div>
                  <strong>
                    <Money cents={w.amount_cents} />
                  </strong>
                  <div className="small muted">
                    {formatDateTime(w.created_at)} · {w.pix_key}
                  </div>
                  {w.review_note ? <div className="small muted">Nota: {w.review_note}</div> : null}
                </div>
                <WithdrawalBadge status={w.status} />
              </div>
            ))
          )}
        </div>
      </div>

      <div className="card section">
        <div className="spread" style={{ marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
          <h2 style={{ margin: 0 }}>Extrato</h2>
          <div className="small muted">
            Entradas <span style={{ color: 'var(--success)' }}>{formatBRL(statement.credits)}</span> · Saídas {formatBRL(Math.abs(statement.debits))} · {statement.count} lançamento(s)
          </div>
        </div>
        <Form key={`${type}|${sp.de}|${sp.ate}`} className="inline-form" action="/dashboard/financeiro" style={{ marginBottom: 12 }}>
          <select name="tipo" defaultValue={type ?? ''} aria-label="Tipo de movimentação">
            {LEDGER_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
          <input type="date" name="de" defaultValue={sp.de ?? ''} aria-label="Data inicial" />
          <input type="date" name="ate" defaultValue={sp.ate ?? ''} aria-label="Data final" />
          <button type="submit" className="btn-sm">Filtrar</button>
          {filtered ? <Link className="btn-sm btn-quiet" href="/dashboard/financeiro">Limpar</Link> : null}
        </Form>
        {statement.rows.length === 0 ? (
          <Empty>{filtered ? 'Nenhuma movimentação com estes filtros.' : 'Sem movimentações ainda.'}</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Tipo</th>
                  <th>Descrição</th>
                  <th className="right">Valor</th>
                </tr>
              </thead>
              <tbody>
                {statement.rows.map((e) => (
                  <tr key={e.id}>
                    <td className="small">{formatDateTime(e.created_at)}</td>
                    <td>{LEDGER_LABELS[e.type] ?? e.type}</td>
                    <td className="small muted">
                      {e.type === 'payment' || e.type === 'fee' || e.type === 'refund' ? (
                        <Link href={`/dashboard/cobrancas/${e.ref_id}`}>{e.description}</Link>
                      ) : (
                        e.description
                      )}
                    </td>
                    <td className={`right ${e.amount_cents < 0 ? 'muted' : ''}`} style={e.amount_cents < 0 ? undefined : { color: 'var(--success)' }}>
                      <Money cents={e.amount_cents} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {statement.count > statement.rows.length ? (
          <p className="small muted" style={{ marginTop: 8 }}>Mostrando os {statement.rows.length} lançamentos mais recentes. Use o filtro de período para ver o restante.</p>
        ) : null}
      </div>
    </>
  );
}
