import Link from 'next/link';
import { redirect } from 'next/navigation';
import { autoSubmitIfComplete, missingItems } from '@/lib/domain/profile';
import type { ReactNode } from 'react';
import { requireMerchant } from '@/lib/auth';
import { Flash, MerchantBadge, PageHead } from '@/components/ui';
import { formatDateTime, maskDocument } from '@/lib/util';
import { getKycItems, requiredKinds, type KycItem } from '@/lib/domain/kyc';
import { cadastroProgress, getProfile, resolvePersonType, UF_LIST } from '@/lib/domain/profile';
import { phoneLinkAction } from './kyc-actions';
import { saveCadastroAction, submitCadastroAction } from './actions';
import { PasswordForm } from '@/components/password-form';
import { AccountTrack } from '@/components/account-track';
import { DocCapture } from '@/components/doc-capture';
import { AddressFields } from '@/components/address-fields';
import { canOperate } from '@/lib/domain/users';
import { getUserAccount } from '@/lib/domain/account';

export const dynamic = 'force-dynamic';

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
  const [sp, account, profile, kyc] = await Promise.all([searchParams, getUserAccount(user.id), getProfile(merchant.id), getKycItems(merchant)]);
  // Conta incompleta que já tem dados e documentos completos vai para análise sem clique.
  // Conta reprovada não é reenviada aqui: só ao salvar uma correção.
  if (merchant.status === 'incomplete' && !missingItems(merchant, profile, kyc).length && (await autoSubmitIfComplete(merchant.id, ['incomplete']))) redirect('/dashboard/cadastro/em-analise');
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
        : { cls: '', text: canOperate(merchant) ? 'Cobranças, links e produtos já funcionam. Para sacar, o cadastro precisa ser aprovado.' : 'Acesso limitado até a aprovação: você pode navegar, mas não pode criar cobranças, links de pagamento nem chaves de API, nem fazer saques.' };

  const dataDone = steps[1].state === 'done';
  const dados = (
    <div className="grid grid-2 section" id="dados">
      <div className="card">
        <h2>{isPJ ? 'Dados da empresa e endereço' : 'Dados pessoais e endereço'}</h2>
        <p className="small muted">Salve os dados e depois envie as fotos dos documentos.</p>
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
  );
  const documentos = (
    <div className="card section" id="documentos">
      <h2>Documentos</h2>
      {editable ? (
        <>
          <p className="small muted">Um passo por vez, com foto tirada na hora ou arquivo (JPG, PNG ou PDF). {isPJ ? 'O documento com foto é o do titular da empresa.' : 'Vale CNH, RG ou passaporte.'}</p>
          <DocCapture
            key={docItems.map((i) => i.state).join()}
            items={docItems.map((i) => ({ kind: i.kind, state: i.state, reviewNote: i.file?.reviewNote ?? null }))}
            dataDone={dataDone}
            submit={submitCadastroAction}
            phoneLink={phoneLinkAction}
          />
        </>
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
  );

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
          <span className={`badge ${banner.cls}`} style={{ marginRight: 8 }}>{approved ? 'Aprovada' : merchant.status === 'under_review' ? 'Em análise' : canOperate(merchant) ? 'Modo de teste' : 'Limitada'}</span>
          {banner.text}
          {approved ? null : <> <Link href="/dashboard/suporte?assunto=documentos">Falar com o suporte</Link></>}
        </p>
        {merchant.status === 'rejected' && merchant.status_reason ? (
          <p className="small" style={{ marginTop: 8 }}>Motivo da reprovação: {merchant.status_reason}</p>
        ) : null}
      </div>

      {approved ? null : <div className="cad-track"><AccountTrack status={merchant.status} reason={merchant.status_reason} steps={steps} /></div>}

      {editable && dataDone ? <>{documentos}{dados}</> : <>{dados}{documentos}</>}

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
