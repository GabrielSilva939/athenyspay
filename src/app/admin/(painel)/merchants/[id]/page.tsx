import Link from 'next/link';
import { notFound } from 'next/navigation';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { getBalanceCents } from '@/lib/domain/ledger';
import { listTerms, PAYMENT_METHODS } from '@/lib/domain/terms';
import { getKycItems } from '@/lib/domain/kyc';
import { getProfile, missingProfileFields } from '@/lib/domain/profile';
import { reviewMerchantAction, updateFeesAction, updateTermsAction, reviewKycAction } from '../../../actions';
import { ADMIN_STATUS_LABELS, Empty, Flash, Kpi, MerchantBadge, PageHead, PaymentBadge } from '@/components/ui';
import { formatBRL, formatDateTime, maskDocument } from '@/lib/util';
import type { MerchantRow, PaymentRow } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function AdminMerchantDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; erro?: string }>;
}) {
  await requireAdmin();
  const { id } = await params;
  const sp = await searchParams;
  const m = await db().first<MerchantRow & { email: string }>(
    'SELECT m.*, u.email FROM merchants m JOIN users u ON u.id = m.user_id WHERE m.id = ?',
    [id],
  );
  if (!m) notFound();
  const balance = await getBalanceCents(m.id);
  const methodTerms = await listTerms(m.id);
  const kyc = await getKycItems(m);
  const profile = await getProfile(m.id);
  const profileMissing = missingProfileFields(m, profile);
  const fullDoc = (d: string | null) => {
    const v = (d ?? '').replace(/\D/g, '');
    if (v.length === 11) return v.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
    if (v.length === 14) return v.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
    return v || '—';
  };
  const payments = await db().all<PaymentRow>('SELECT * FROM payments WHERE merchant_id = ? ORDER BY created_at DESC LIMIT 10', [m.id]);
  const feePercent = (m.fee_bps / 100).toFixed(2).replace('.', ',');
  const canApprove = m.status === 'under_review';
  // Documento pendente é aprovado junto com o clique; só falta ou rejeição bloqueia.
  const kycPending = kyc.filter((i) => i.required && i.state !== 'approved').map((i) => `${i.label} (${i.state === 'missing' ? 'não enviado' : i.state === 'pending' ? 'aguardando análise' : 'rejeitado'})`);
  const kycBlocking = kyc.filter((i) => i.required && (i.state === 'missing' || i.state === 'rejected'));
  const approveBlocked = !canApprove || kycBlocking.length > 0;
  const canSuspend = m.status === 'approved';
  const canReactivate = m.status === 'suspended';

  return (
    <>
      <PageHead
        title={m.brand_name}
        description={`${m.email} · ${m.legal_name ?? 'Razão social não informada'}`}
        actions={
          <>
            <MerchantBadge status={m.status} />
            <Link className="btn btn-sm" href="/admin/merchants">Voltar</Link>
          </>
        }
      />
      <Flash ok={sp.ok} erro={sp.erro} />

      <div className="grid grid-3">
        <Kpi label="Saldo" value={formatBRL(balance)} />
        <Kpi label="Documento" value={maskDocument(m.document)} sub={m.website ?? 'Sem site'} />
        <Kpi label="Taxa atual" value={`${feePercent}% + ${formatBRL(m.fixed_fee_cents)}`} />
      </div>

      <div className="card section">
        <h2>Dados enviados no cadastro</h2>
        <p className="small muted">
          {profileMissing.length === 0
            ? 'Cadastro completo.'
            : `Faltam dados: ${profileMissing.join(', ')}.`}
        </p>
        <div className="grid grid-2" style={{ gap: 0 }}>
          {[
            ['Tipo de conta', profile?.person_type === 'pj' ? 'Pessoa jurídica (CNPJ)' : profile?.person_type === 'pf' ? 'Pessoa física (CPF)' : 'Não informado'],
            [m.document && m.document.length === 14 ? 'CNPJ' : 'CPF', fullDoc(m.document)],
            ['Razão social / nome', m.legal_name ?? '—'],
            ['Representante / responsável', profile?.responsible_name ?? '—'],
            ...(profile?.person_type === 'pj' ? [] : [
              ['Nascimento', profile?.birth_date ? profile.birth_date.split('-').reverse().join('/') : '—'],
              ['Nome da mãe', profile?.mother_name ?? '—'],
            ]),
            ['Marca', m.brand_name],
            ['E-mail de acesso', m.email],
            ['Telefone', m.phone ?? '—'],
            ['Site', m.website ?? '—'],
            ['Endereço', profile ? [profile.street, profile.number, profile.complement, profile.district, profile.city && `${profile.city}${profile.state ? ` - ${profile.state}` : ''}`, profile.zip && `CEP ${profile.zip}`].filter(Boolean).join(', ') || '—' : '—'],
            ['Chave Pix para saques', m.withdrawal_pix_key ?? '—'],
          ].map(([label, value]) => (
            <div className="list-item" key={label} style={{ alignItems: 'flex-start' }}>
              <span className="small muted" style={{ minWidth: 130 }}>{label}</span>
              <span style={{ textAlign: 'right', wordBreak: 'break-word' }}>{value}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-2 section">
        <div className="card">
          <h2>Análise do cadastro</h2>
          <p>Decisão registrada em auditoria. Motivo é obrigatório na suspensão e na rejeição.</p>
          {m.status_reason ? <p>Último motivo: {m.status_reason}</p> : null}
          {!canApprove ? (
            <div className="notice" style={{ marginBottom: 12 }}>
              <strong>Ainda não está para aprovar.</strong> Status atual: {ADMIN_STATUS_LABELS[m.status]}. O botão Aprovar libera quando o cadastro estiver em &quot;Cadastros para aprovar&quot;.
            </div>
          ) : null}
          {canApprove ? (
            <div className="notice" style={{ marginBottom: 12 }}>
              <strong>Pendências para aprovar</strong>
              {kycPending.length === 0 ? <p>Documentos obrigatórios aprovados.</p> : kycBlocking.length === 0 ? <p>Documentos pendentes serão aprovados junto com o cadastro:</p> : (
                <ul>{kycPending.map((t) => <li key={t}>Documento: {t}</li>)}</ul>
              )}
              {profileMissing.length > 0 ? <p className="small">Dados do cadastro que faltam (não bloqueiam): {profileMissing.join(', ')}.</p> : null}
            </div>
          ) : null}
          <form action={reviewMerchantAction.bind(null, 'approve')} className="stack">
            <input type="hidden" name="id" value={m.id} />
            <div className="row">
              <label>
                Taxa (%) ao aprovar
                <input name="fee_percent" defaultValue={feePercent} inputMode="decimal" />
              </label>
              <label>
                Taxa fixa (R$) ao aprovar
                <input name="fixed_fee" defaultValue={(m.fixed_fee_cents / 100).toFixed(2).replace('.', ',')} inputMode="decimal" />
              </label>
            </div>
            <label>
              Motivo (opcional para aprovação)
              <input name="reason" maxLength={300} />
            </label>
            <div className="row">
              <button className="btn-primary" type="submit" formAction={reviewMerchantAction.bind(null, 'approve')} disabled={approveBlocked} title={approveBlocked ? 'Faltam documentos obrigatórios ou há documento rejeitado' : undefined}>Aprovar cadastro e documentos</button>
              <button type="submit" formAction={reviewMerchantAction.bind(null, 'reject')} disabled={!canApprove} className="btn-danger">Rejeitar</button>
              <button type="submit" formAction={reviewMerchantAction.bind(null, 'suspend')} disabled={!canSuspend} className="btn-danger">Suspender</button>
              <button type="submit" formAction={reviewMerchantAction.bind(null, 'reactivate')} disabled={!canReactivate}>Reativar</button>
            </div>
          </form>
        </div>

        <div className="card">
          <h2>Taxas</h2>
          <p>Percentual sobre o valor e taxa fixa por cobrança paga. Valem para cobranças criadas a partir de agora.</p>
          <form action={updateFeesAction} className="stack">
            <input type="hidden" name="id" value={m.id} />
            <div className="form-row">
              <label>
                Percentual (%)
                <input name="fee_percent" required defaultValue={feePercent} inputMode="decimal" />
              </label>
              <label>
                Taxa fixa (R$)
                <input name="fixed_fee" required defaultValue={(m.fixed_fee_cents / 100).toFixed(2).replace('.', ',')} inputMode="decimal" />
              </label>
            </div>
            <button className="btn-primary" type="submit">Salvar taxas</button>
          </form>
        </div>

        <div className="card">
          <h2>Taxas e prazos por método</h2>
          <p>Taxa cobrada por transação. Não há retenção de saldo: o valor pago fica disponível para saque na hora (D+0).</p>
          {methodTerms.map((t) => {
            const meta = PAYMENT_METHODS.find((x) => x.id === t.method)!;
            if (!meta.available) {
              return (
                <p key={t.method} className="small muted">
                  <b>{meta.label}:</b> em breve (aguarda integração com adquirente).
                </p>
              );
            }
            return (
              <form key={t.method} action={updateTermsAction} className="stack" style={{ marginBottom: 16 }}>
                <input type="hidden" name="id" value={m.id} />
                <input type="hidden" name="method" value={t.method} />
                <b>{meta.label}</b> <span className="small muted">{t.source === 'custom' ? '(configuração própria)' : '(usa taxa padrão da loja)'}</span>
                <div className="form-row">
                  <label>
                    Percentual (%)
                    <input name="fee_percent" required defaultValue={(t.feeBps / 100).toFixed(2).replace('.', ',')} inputMode="decimal" />
                  </label>
                  <label>
                    Taxa fixa (R$)
                    <input name="fixed_fee" required defaultValue={(t.fixedFeeCents / 100).toFixed(2).replace('.', ',')} inputMode="decimal" />
                  </label>
                  <input type="hidden" name="release_days" value="0" />
                  <span className="small muted">Liberação: D+0 (sem retenção)</span>
                </div>
                <button className="btn-primary" type="submit">Salvar {meta.label}</button>
              </form>
            );
          })}
        </div>
      </div>

      <div className="card section">
        <h2>Documentos (KYC)</h2>
        <p className="small muted">Confira cada arquivo. A aprovação da conta exige todos os obrigatórios aprovados.</p>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Documento</th>
                <th>Situação</th>
                <th>Arquivo</th>
                <th>Análise</th>
              </tr>
            </thead>
            <tbody>
              {kyc.map((item) => (
                <tr key={item.kind}>
                  <td>
                    <b>{item.label}</b>
                    {item.required ? <span className="small muted"> · obrigatório</span> : null}
                  </td>
                  <td>
                    <span className={`badge ${item.state === 'approved' ? 'badge-success' : item.state === 'rejected' ? 'badge-danger' : item.state === 'pending' ? 'badge-warn' : ''}`}>
                      {item.state === 'missing' ? 'Não enviado' : item.state === 'pending' ? 'Aguardando análise' : item.state === 'approved' ? 'Aprovado' : 'Rejeitado'}
                    </span>
                  </td>
                  <td className="small">
                    {item.file ? (
                      <>
                        <a href={`/api/internal/kyc/${item.file.id}`} target="_blank" rel="noopener">{item.file.filename}</a>
                        {/\.(jpe?g|png)$/i.test(item.file.filename) ? (
                          <a href={`/api/internal/kyc/${item.file.id}`} target="_blank" rel="noopener" style={{ display: 'block', marginTop: 6 }}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={`/api/internal/kyc/${item.file.id}`} alt={item.label} style={{ maxWidth: 220, maxHeight: 160, borderRadius: 8, border: '1px solid var(--line, #333)' }} />
                          </a>
                        ) : null}
                        <div className="muted">{new Date(item.file.createdAt).toLocaleDateString('pt-BR')} · {item.file.sizeBytes < 1024 ? `${item.file.sizeBytes} B` : `${(item.file.sizeBytes / 1024).toFixed(0)} KB`}</div>
                      </>
                    ) : '—'}
                  </td>
                  <td>
                    {item.file && item.state === 'pending' ? (
                      <div className="stack">
                        <form action={reviewKycAction}>
                          <input type="hidden" name="merchant_id" value={m.id} />
                          <input type="hidden" name="file_id" value={item.file.id} />
                          <input type="hidden" name="op" value="approve" />
                          <button className="btn-sm" type="submit">Aprovar</button>
                        </form>
                        <form action={reviewKycAction} className="stack">
                          <input type="hidden" name="merchant_id" value={m.id} />
                          <input type="hidden" name="file_id" value={item.file.id} />
                          <input type="hidden" name="op" value="reject" />
                          <input name="note" required placeholder="Motivo da rejeição" maxLength={300} />
                          <button className="btn-sm" type="submit">Rejeitar</button>
                        </form>
                      </div>
                    ) : item.file?.reviewNote ? <span className="small">Motivo: {item.file.reviewNote}</span> : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card section">
        <h2>Últimas cobranças</h2>
        {payments.length === 0 ? (
          <Empty>Nenhuma cobrança.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Criada</th>
                  <th>Cliente</th>
                  <th className="right">Valor</th>
                  <th className="right">Taxa</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="small">{formatDateTime(p.created_at)}</td>
                    <td>{p.customer_name}</td>
                    <td className="right">{formatBRL(p.amount_cents)}</td>
                    <td className="right small muted">{formatBRL(p.fee_cents)}</td>
                    <td><PaymentBadge status={p.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
