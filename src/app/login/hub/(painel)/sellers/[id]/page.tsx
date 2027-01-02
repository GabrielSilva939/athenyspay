import Link from 'next/link';
import { HubConfirm } from '@/components/hub-confirm';
import { notFound } from 'next/navigation';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { periodStart } from '@/lib/domain/admin-metrics';
import { HUB } from '@/lib/domain/hub';
import { getBalanceCents } from '@/lib/domain/ledger';
import { getControls, reviewQueue } from '@/lib/domain/merchants';
import { getKycItems } from '@/lib/domain/kyc';
import { getProfile, missingProfileFields } from '@/lib/domain/profile';
import { resolveTerms } from '@/lib/domain/terms';
import { FeeForm } from '@/components/hub-ui';
import { RouteForm, WithdrawalFeeForm } from '@/components/hub-routes';
import { merchantRoutes } from '@/lib/domain/pix-route';
import { APPROVE_SECONDS, NEXT_MINUTES, PREVIEW_DEFAULT } from '@/lib/domain/push-preview';
import { withdrawalFee } from '@/lib/domain/withdrawal-fee';
import { BackToList } from '@/components/hub-list';
import { KycDocs, KycReview } from '@/components/kyc-review';
import { CopyButton, SubmitButton } from '@/components/client-ui';
import { Empty, Flash, MerchantBadge, PageHead, PaymentBadge, WithdrawalBadge } from '@/components/ui';
import { supportUrl } from '@/lib/support';
import { ago, formatBRL, formatDateTime } from '@/lib/util';
import type { MerchantRow, PaymentRow, WithdrawalRow } from '@/lib/types';
import { approveMerchantAction, askFixAction, blockSellerAction, closeSellerAction, pushPreviewAction, reopenSellerAction, setMerchantRoutesAction, unblockSellerAction, updateFeesAction, updateWithdrawalFeeAction } from '../../../actions';

export const dynamic = 'force-dynamic';

function fullDoc(d: string | null): string {
  const v = (d ?? '').replace(/\D/g, '');
  if (v.length === 11) return v.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  if (v.length === 14) return v.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  return v;
}

export default async function HubSeller({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const me = await requireAdmin();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const m = await db().first<MerchantRow & { email: string }>('SELECT m.*, u.email FROM merchants m JOIN users u ON u.id = m.user_id WHERE m.id = ?', [id]);
  if (!m) notFound();
  const reviewing = m.status === 'under_review';
  const [queue, balance, terms, kyc, profile, control, sums, payments, withdrawals, pix, saque] = await Promise.all([
    reviewing ? reviewQueue() : [],
    getBalanceCents(m.id),
    resolveTerms(m.id),
    getKycItems(m),
    getProfile(m.id),
    getControls(m.id),
    db().first<{ sold: number; n: number; month: number; fees: number }>(
      `SELECT COALESCE(SUM(amount_cents), 0) AS sold, COUNT(*) AS n, COALESCE(SUM(CASE WHEN paid_at >= ? THEN amount_cents END), 0) AS month,
              COALESCE(SUM(fee_cents), 0) AS fees FROM payments WHERE merchant_id = ? AND status = 'paid'`,
      [periodStart('30'), m.id],
    ),
    db().all<PaymentRow>('SELECT * FROM payments WHERE merchant_id = ? ORDER BY created_at DESC LIMIT 8', [m.id]),
    db().all<WithdrawalRow>('SELECT * FROM withdrawals WHERE merchant_id = ? ORDER BY created_at DESC LIMIT 5', [m.id]),
    merchantRoutes(m.id),
    withdrawalFee(m.id),
  ]);
  const closed = !!control?.closed_at;
  const email = control?.closed_email ?? m.email;
  const missing = missingProfileFields(m, profile);
  const docs = kyc.flatMap((i) => (i.file ? [{ id: i.file.id, kind: i.kind, label: i.label, state: i.state, pdf: i.file.mime === 'application/pdf', sentAt: formatDateTime(i.file.createdAt), note: i.file.reviewNote }] : []));
  const absent = kyc.filter((i) => !i.file);
  const place = queue.findIndex((x) => x.id === m.id);
  const after = queue.length > 1 ? queue[(place + 1) % queue.length].id : '';
  const phone = (m.phone ?? '').replace(/\D/g, '');
  const address = profile && [profile.street, profile.number, profile.complement, profile.district, profile.city && `${profile.city}${profile.state ? ` - ${profile.state}` : ''}`, profile.zip && `CEP ${profile.zip}`].filter(Boolean).join(', ');
  const data: [string, string | null | undefined][] = [
    ['Tipo', profile?.person_type === 'pj' ? 'Pessoa jurídica' : profile?.person_type === 'pf' ? 'Pessoa física' : null],
    ['CPF ou CNPJ', fullDoc(m.document)],
    ['Nome ou razão social', m.legal_name],
    ['Responsável', profile?.responsible_name],
    ...(profile?.person_type === 'pj' ? [] : [['Nascimento', profile?.birth_date?.split('-').reverse().join('/')], ['Nome da mãe', profile?.mother_name]] as [string, string | null | undefined][]),
    ['E-mail', email],
    ['Celular', m.phone],
    ['Site', m.website],
    ['Endereço', address],
    ['Chave Pix de saque', m.withdrawal_pix_key],
    ['Conta criada em', formatDateTime(m.created_at)],
  ];

  const back = <BackToList href={`${HUB}/sellers`}>Sellers</BackToList>;
  const whats = phone.length >= 10 ? <a className="btn btn-sm" href={supportUrl(phone.length <= 11 ? `55${phone}` : phone, `Olá! Aqui é da Athenys Pay, sobre a loja ${m.brand_name}.`)} target="_blank" rel="noopener noreferrer">WhatsApp</a> : null;
  const rest = (
    <>
      <dl className="hub-nums">
        <div><dt>Vendeu no total</dt><dd>{formatBRL(Number(sums?.sold ?? 0))}</dd><small>{Number(sums?.n ?? 0)} vendas pagas</small></div>
        <div><dt>Últimos 30 dias</dt><dd>{formatBRL(Number(sums?.month ?? 0))}</dd></div>
        <div className="gold"><dt>Rendeu para a Athenys</dt><dd>{formatBRL(Number(sums?.fees ?? 0))}</dd><small>Taxas do Pix</small></div>
        <div><dt>Saldo do seller</dt><dd>{formatBRL(balance)}</dd></div>
      </dl>

      {closed ? null : (
        <div className="hub-line">
          <span><b>Taxa do Pix</b><small>Mude e salve: vale na próxima cobrança</small></span>
          <FeeForm action={updateFeesAction} id={m.id} bps={terms.feeBps} fixedCents={terms.fixedFeeCents} name={m.brand_name} />
        </div>
      )}
      {closed ? null : (
        <div className="hub-line">
          <span><b>Taxa de saque</b><small>Vazio usa a padrão, de {formatBRL(saque.standard)}</small></span>
          <WithdrawalFeeForm action={updateWithdrawalFeeAction} id={m.id} cents={saque.own ? saque.cents : null} standard={saque.standard} name={m.brand_name} />
        </div>
      )}
      {closed || reviewing || !pix.options.length ? null : (
        <div className="hub-line">
          <span><b>Rotas do Pix</b><small>Por onde esta conta pode vender. Vale na próxima cobrança</small></span>
          <RouteForm action={setMerchantRoutesAction} id={m.id} name={m.brand_name} options={pix.options} routes={pix.routes} />
        </div>
      )}
      <div className="hub-cols">
        <section>
          <h2>Dados</h2>
          {data.map(([label, value]) => <div className="list-item hub-data" key={label}><span>{label}</span><span>{value || 'Não informado'}{label === 'Chave Pix de saque' && value ? <> <CopyButton text={value} /></> : null}</span></div>)}
        </section>
        {reviewing ? null : (
          <section>
            <h2>Documentos</h2>
            <KycDocs docs={docs} missing={absent.map((i) => ({ kind: i.kind, label: i.label, required: i.required }))} />
          </section>
        )}
        <section>
          <h2>Últimas vendas</h2>
          {payments.length ? payments.map((p) => (
            <div className="list-item hub-row" key={p.id}><span><b>{p.customer_name}</b><small>{formatDateTime(p.created_at)} · taxa {formatBRL(p.fee_cents)}</small></span><span className="right"><b>{formatBRL(p.amount_cents)}</b><PaymentBadge status={p.status} /></span></div>
          )) : <Empty>Nenhuma cobrança.</Empty>}
        </section>
        <section>
          <h2>Saques</h2>
          {withdrawals.length ? withdrawals.map((w) => (
            <div className="list-item hub-row" key={w.id}><span><b>{formatBRL(w.amount_cents)}</b><small>{formatDateTime(w.created_at)}</small></span><WithdrawalBadge status={w.status} /></div>
          )) : <Empty>Nenhum saque.</Empty>}
        </section>
      </div>

      {closed || reviewing ? null : (
        <section className="hub-sec">
          <h2>Ver os avisos de venda no celular</h2>
          <p className="small">Cada valor é uma venda de exemplo: chega a pendente e depois a aprovada. Não cria venda nem saldo. Use só em conta de vocês.</p>
          <form action={pushPreviewAction} className="stack" style={{ maxWidth: 360 }}>
            <input type="hidden" name="id" value={m.id} />
            <label>Valores, separados por espaço<input name="sales" required maxLength={120} defaultValue={PREVIEW_DEFAULT} /></label>
            <label>Segundos entre a pendente e a aprovada<input name="seconds" type="number" required min={APPROVE_SECONDS.min} max={APPROVE_SECONDS.max} defaultValue={APPROVE_SECONDS.start} /></label>
            <label>Minutos até a próxima venda<input name="minutes" type="number" required min={NEXT_MINUTES.min} max={NEXT_MINUTES.max} defaultValue={NEXT_MINUTES.start} /></label>
            <HubConfirm userId={me.id} />
            <SubmitButton className="btn-primary" pendingLabel="Enviando…">Mandar avisos</SubmitButton>
          </form>
        </section>
      )}

      {closed ? null : (
        <section className="hub-sec hub-danger">
          <h2>Bloquear ou excluir</h2>
          <div className="hub-cols">
            {m.status !== 'suspended' ? (
              <form action={blockSellerAction} className="stack">
                <p>Bloquear para as vendas na hora. O seller ainda entra e vê o motivo. Dá para liberar depois.</p>
                <input type="hidden" name="id" value={m.id} />
                <label>Motivo<input name="reason" required minLength={3} maxLength={300} /></label>
                <SubmitButton className="btn-danger" pendingLabel="Bloqueando…">Bloquear conta</SubmitButton>
              </form>
            ) : null}
            <details>
              <summary>Excluir conta</summary>
              <form action={closeSellerAction} className="stack">
                <p>O seller perde o acesso e as chaves de API, e os checkouts param. As vendas ficam guardadas e dá para restaurar. Só não é possível com saque em aberto.</p>
                <input type="hidden" name="id" value={m.id} />
                <label>Digite o nome da loja: {m.brand_name}<input name="confirm" required autoComplete="off" /></label>
                <HubConfirm userId={me.id} />
                {balance > 0 ? <label className="hub-check"><input type="checkbox" name="with_balance" value="1" required />Sei que ele ainda tem {formatBRL(balance)} de saldo, e que a Athenys continua devendo esse valor.</label> : null}
                <SubmitButton className="btn-danger" pendingLabel="Excluindo…">Excluir conta</SubmitButton>
              </form>
            </details>
          </div>
        </section>
      )}
    </>
  );

  // Na fila, a página é só a conferência: fotos, dados e decisão. O resto fica recolhido embaixo.
  if (reviewing && !closed) {
    const pj = profile?.person_type === 'pj';
    return (
      <>
        {back}
        <PageHead
          title={m.brand_name}
          description={queue.length > 1 ? `Cadastro ${place + 1} de ${queue.length} · esperando ${ago(m.updated_at)}` : `Esperando ${ago(m.updated_at)}`}
          actions={<>{whats}{after ? <Link className="btn btn-sm btn-quiet" href={`${HUB}/sellers/${after}`} replace>Pular</Link> : null}</>}
        />
        <Flash ok={sp.ok} erro={sp.erro} />
        <KycReview
          key={m.id}
          merchantId={m.id}
          name={m.brand_name}
          docs={docs}
          missing={kyc.filter((i) => i.required && !i.file).map((i) => i.label)}
          blank={missing}
          after={after}
          routes={pix.options.length ? { options: pix.options, granted: pix.routes.granted, primary: pix.routes.primary } : null}
          approve={approveMerchantAction}
          fix={askFixAction}
          data={([
            [pj ? 'Responsável' : 'Nome', profile?.responsible_name || m.legal_name],
            ...(pj ? [['Razão social', m.legal_name]] : []),
            [pj ? 'CNPJ' : 'CPF', fullDoc(m.document)],
            ['Nascimento', profile?.birth_date?.split('-').reverse().join('/')],
            ...(pj ? [] : [['Nome da mãe', profile?.mother_name]]),
          ] as [string, string | null | undefined][]).map(([label, value]) => [label, value || 'Não informado'])}
        />
        <details className="hub-rest"><summary>Taxa, contato, vendas e bloqueio</summary>{rest}</details>
      </>
    );
  }

  return (
    <>
      {back}
      <PageHead title={m.brand_name} description={email} actions={<>{closed ? <span className="badge">Conta excluída</span> : <MerchantBadge status={m.status} />}{whats}</>} />
      <Flash ok={sp.ok} erro={sp.erro} />
      {closed ? (
        <div className="hub-line">
          <span><b>Conta excluída em {formatDateTime(control!.closed_at)}</b><small>Ninguém entra e os checkouts estão parados. As vendas continuam guardadas.</small></span>
          <form action={reopenSellerAction}><input type="hidden" name="id" value={m.id} /><SubmitButton className="btn-sm btn-primary" pendingLabel="Restaurando…">Restaurar conta</SubmitButton></form>
        </div>
      ) : m.status === 'suspended' ? (
        <div className="hub-line">
          <span><b>Conta bloqueada</b><small>{m.status_reason ?? 'Sem motivo registrado'}</small></span>
          <form action={unblockSellerAction}><input type="hidden" name="id" value={m.id} /><SubmitButton className="btn-sm btn-primary" pendingLabel="Liberando…">Liberar conta</SubmitButton></form>
        </div>
      ) : null}

      {rest}
    </>
  );
}
