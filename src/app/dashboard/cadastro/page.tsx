import Link from 'next/link';
import { redirect } from 'next/navigation';
import { autoSubmitIfComplete } from '@/lib/domain/profile';
import type { ReactNode } from 'react';
import { requireMerchant } from '@/lib/auth';
import { Flash, MerchantBadge, PageHead } from '@/components/ui';
import { formatDateTime, maskDocument } from '@/lib/util';
import { getKycItems, requiredKinds, type KycItem } from '@/lib/domain/kyc';
import { cadastroProgress, getProfile, resolvePersonType, UF_LIST, type ProfileRow } from '@/lib/domain/profile';
import { submitDocumentsAction } from './kyc-actions';
import { saveCadastroAction } from './actions';
import { PasswordForm } from '@/components/password-form';
import { DocumentsForm, type DocumentRow } from '@/components/documents-form';
import { AddressFields } from '@/components/address-fields';
import { getUserAccount } from '@/lib/domain/account';

export const dynamic = 'force-dynamic';

const STATE_BADGE: Record<string, { label: string; cls: string }> = {
  done: { label: 'Concluído', cls: 'badge-success' },
  current: { label: 'Em andamento', cls: 'badge-warn' },
  pending: { label: 'Pendente', cls: '' },
  rejected: { label: 'Reprovado', cls: 'badge-danger' },
};

const DOC_STATE: Record<string, { label: string; cls: string }> = {
  missing: { label: 'Não enviado', cls: '' },
  pending: { label: 'Em análise', cls: 'badge-warn' },
  approved: { label: 'Aprovado', cls: 'badge-success' },
  rejected: { label: 'Rejeitado', cls: 'badge-danger' },
};

const digitsOnly = (v: string | null | undefined) => (v ?? '').replace(/\D/g, '');

function Row({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="list-item" style={{ alignItems: 'flex-start' }}>
      <span className="small muted" style={{ minWidth: 150 }}>{label}</span>
      <span style={{ textAlign: 'right', wordBreak: 'break-word' }}>{value || '—'}</span>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label>{label}{children}</label>;
}

export default async function CadastroPage({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const { user, merchant } = await requireMerchant();
  // Conta incompleta que já tem dados e documentos completos vai para análise sem clique.
  // Conta reprovada não é reenviada aqui: só ao salvar uma correção.
  if (await autoSubmitIfComplete(merchant.id, ['incomplete'])) redirect('/dashboard/cadastro/em-analise');
  const sp = await searchParams;
  const account = await getUserAccount(user.id);
  const profile = (await getProfile(merchant.id)) as ProfileRow | null;
  const kyc = await getKycItems(merchant);
  const personType = resolvePersonType(merchant, profile);
  const isPJ = personType === 'pj';
  const steps = cadastroProgress(merchant, profile, kyc);

  const editable = merchant.status === 'incomplete' || merchant.status === 'rejected';
  const approved = merchant.status === 'approved';
  const hasDocumentNumber = Boolean(merchant.document);

  // Itens na ordem pedida: contrato social (PJ), frente, verso e selfie.
  const order = requiredKinds(merchant, personType);
  const docItems = order.map((kind) => kyc.find((i) => i.kind === kind)!).filter(Boolean) as KycItem[];

  const addressLine = profile
    ? [profile.street, profile.number, profile.complement, profile.district, profile.city && `${profile.city}${profile.state ? ` - ${profile.state}` : ''}`, profile.zip && `CEP ${profile.zip}`]
        .filter(Boolean)
        .join(', ')
    : '';

  const banner = approved
    ? { cls: 'badge-success', text: 'Conta aprovada: acesso total liberado.' }
    : merchant.status === 'under_review'
      ? { cls: 'badge-warn', text: 'Cadastro em análise. Dados e documentos ficam travados até a equipe concluir.' }
      : merchant.status === 'suspended'
        ? { cls: 'badge-danger', text: 'Conta suspensa.' }
        : { cls: '', text: 'Acesso limitado até a aprovação: você pode navegar, mas não pode criar cobranças, links de pagamento nem chaves de API, nem fazer saques.' };

  return (
    <>
      <PageHead
        title="Cadastro"
        description={isPJ ? 'Dados da empresa, documentos e andamento da análise.' : 'Seus dados, documentos e andamento da análise.'}
        actions={<MerchantBadge status={merchant.status} seller />}
      />
      <Flash ok={sp.ok} erro={sp.erro} />

      <div className="card section">
        <p className="small" style={{ margin: 0 }}>
          <span className={`badge ${banner.cls}`} style={{ marginRight: 8 }}>{approved ? 'Aprovada' : merchant.status === 'under_review' ? 'Em análise' : 'Limitada'}</span>
          {banner.text}
          {approved ? null : <> <Link href="/dashboard/suporte?assunto=documentos">Falar com o suporte</Link></>}
        </p>
        {merchant.status === 'rejected' && merchant.status_reason ? (
          <p className="small" style={{ marginTop: 8 }}>Motivo da reprovação: {merchant.status_reason}</p>
        ) : null}
      </div>

      <div className="card section">
        <h2>Andamento do cadastro</h2>
        <ol style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 14 }}>
          {steps.map((step, i) => (
            <li key={step.label} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
              <div style={{ display: 'flex', gap: 12, alignItems: 'center', minWidth: 0 }}>
                <span
                  aria-hidden
                  style={{
                    width: 28, height: 28, borderRadius: 999, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                    background: step.state === 'done' ? 'var(--accent, #ff7a00)' : step.state === 'rejected' ? '#c0392b' : 'none',
                    border: step.state === 'done' || step.state === 'rejected' ? 'none' : '2px solid var(--line, #444)',
                    color: step.state === 'done' || step.state === 'rejected' ? '#fff' : 'inherit',
                  }}
                >
                  {step.state === 'done' ? '✓' : step.state === 'rejected' ? '✕' : i + 1}
                </span>
                <div style={{ minWidth: 0 }}>
                  <strong>{step.label}</strong>
                  <div className="small muted">{step.detail}</div>
                </div>
              </div>
              <span className={`badge ${STATE_BADGE[step.state].cls}`}>{STATE_BADGE[step.state].label}</span>
            </li>
          ))}
        </ol>
        <p className="small muted" style={{ marginTop: 12 }}>Atualizado em {formatDateTime(merchant.updated_at)}. Conta: {user.email}.</p>
      </div>

      <div className="grid grid-2 section" id="dados">
        <div className="card">
          <h2>{isPJ ? 'Dados da empresa e endereço' : 'Dados pessoais e endereço'}</h2>
          <p className="small muted">Campos salvos conforme você preenche. O envio para análise é feito no final, na seção de documentos.</p>
          {!editable ? (
            <p className="small">{approved ? <>Conta aprovada. Para alterar dados, <Link href="/dashboard/suporte?assunto=documentos">fale com o suporte</Link>.</> : 'Cadastro em análise: os dados ficam travados.'}</p>
          ) : null}
          <form action={saveCadastroAction} className="stack" style={{ opacity: editable ? 1 : 0.6 }}>
            <fieldset disabled={!editable} style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 12 }}>
              {hasDocumentNumber ? null : (
                <Field label={isPJ ? 'CNPJ' : 'CPF'}>
                  <input name="document" inputMode="numeric" required placeholder={isPJ ? '00000000000000' : '00000000000'} />
                </Field>
              )}
              <div className="form-row">
                {isPJ ? (
                  <Field label="Razão social">
                    <input name="legal_name" required maxLength={120} defaultValue={merchant.legal_name ?? ''} />
                  </Field>
                ) : null}
                <Field label="Nome da marca">
                  <input name="brand_name" required minLength={2} maxLength={80} defaultValue={merchant.brand_name} />
                </Field>
              </div>
              <Field label={isPJ ? 'Nome completo do representante legal' : 'Nome completo'}>
                <input name="responsible_name" required maxLength={120} defaultValue={profile?.responsible_name ?? (isPJ ? '' : merchant.legal_name ?? '')} />
              </Field>
              <div className="form-row">
                <Field label="Data de nascimento">
                  <input name="birth_date" type="date" required defaultValue={profile?.birth_date ?? ''} />
                </Field>
                {isPJ ? null : (
                  <Field label="Nome da mãe">
                    <input name="mother_name" required maxLength={120} defaultValue={profile?.mother_name ?? ''} />
                  </Field>
                )}
              </div>
              <div className="form-row">
                <Field label="Telefone">
                  <input name="phone" inputMode="tel" required defaultValue={merchant.phone ?? ''} placeholder="31 99999-0000" />
                </Field>
                <Field label="Site (opcional)">
                  <input name="website" type="url" defaultValue={merchant.website ?? ''} placeholder="https://" />
                </Field>
              </div>
              <AddressFields
                defaults={{
                  zip: profile?.zip,
                  number: profile?.number,
                  complement: profile?.complement,
                  street: profile?.street,
                  district: profile?.district,
                  city: profile?.city,
                  state: profile?.state,
                }}
                disabled={!editable}
              />
              <Field label="Chave Pix para saques (opcional por enquanto)">
                <input name="withdrawal_pix_key" maxLength={77} defaultValue={merchant.withdrawal_pix_key ?? ''} placeholder="CPF, CNPJ, e-mail, telefone ou aleatória" />
              </Field>
              <div>
                <button className="btn-primary" type="submit">Salvar dados</button>
              </div>
            </fieldset>
          </form>
        </div>

        <div className="card">
          <h2>{isPJ ? 'Empresa' : 'Titular'}</h2>
          <Row label="Tipo de conta" value={isPJ ? 'Pessoa jurídica (CNPJ)' : 'Pessoa física (CPF)'} />
          <Row label={isPJ ? 'CNPJ' : 'CPF'} value={merchant.document ? maskDocument(merchant.document) : null} />
          <Row label={isPJ ? 'Razão social' : 'Nome completo'} value={merchant.legal_name} />
          {isPJ ? <Row label="Representante legal" value={profile?.responsible_name} /> : null}
          <Row label="Nome da marca" value={merchant.brand_name} />
          <Row label="Telefone" value={merchant.phone} />
          <Row label="Nascimento" value={profile?.birth_date ? profile.birth_date.split('-').reverse().join('/') : null} />
          {isPJ ? null : <Row label="Nome da mãe" value={profile?.mother_name} />}
          <Row label="Endereço" value={addressLine} />
          <Row label="Site" value={merchant.website} />
          <Row label="Chave Pix para saques" value={merchant.withdrawal_pix_key} />
        </div>
      </div>

      <div className="card section" id="documentos">
        <h2>Documentos</h2>
        <p className="small muted">
          {isPJ
            ? 'Contrato social ou CCMEI da empresa, e documento com foto do titular (frente e verso) com a selfie segurando o documento.'
            : 'Documento com foto (CNH, RG ou passaporte), frente e verso, e selfie segurando o documento.'}
        </p>
        <p className="small muted">
          Pode ser foto (da galeria, dos arquivos ou tirada na hora) ou PDF, até 1 MB. Fotos grandes são reduzidas automaticamente. Um novo envio substitui o anterior.
        </p>
        {editable ? (
          <DocumentsForm
            action={submitDocumentsAction}
            dataDone={steps[1].state === 'done'}
            items={docItems.map((i): DocumentRow => ({
              kind: i.kind,
              label: i.label,
              hint: i.hint,
              state: i.state,
              fileName: i.file?.filename ?? null,
              reviewNote: i.file?.reviewNote ?? null,
            }))}
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Documento</th>
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody>
                {docItems.map((item) => (
                  <tr key={item.kind}>
                    <td>
                      <b>{item.label}</b>
                      {item.file ? <div className="small muted">Enviado: {item.file.filename}</div> : null}
                    </td>
                    <td>
                      <span className={`badge ${DOC_STATE[item.state].cls}`}>{DOC_STATE[item.state].label}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="grid grid-2 section">
        <div className="card">
          <h2>Minha conta</h2>
          <Row label="Nome de acesso" value={account?.name} />
          <Row label="E-mail de login" value={account?.email ?? user.email} />
          <Row label="Conta criada em" value={account ? formatDateTime(account.created_at) : null} />
        </div>
        <div className="card">
          <h2>Alterar senha</h2>
          <PasswordForm area="merchant" />
        </div>
      </div>
    </>
  );
}
