import { UF_LIST } from '../uf';
import { db } from '../db';
import { seal } from '../vault';
import { AppError, isValidCnpj, isValidCpf, nowIso } from '../util';
import { runAfterResponse } from '../background';
import { audit } from './audit';
import { getKycItems, personTypeFrom, type KycItem } from './kyc';
import { submitForReview } from './merchants';
import type { MerchantRow } from '../types';

export type PersonType = 'pf' | 'pj';

export interface ProfileRow {
  merchant_id: string;
  person_type: PersonType;
  responsible_name: string | null;
  birth_date: string | null;
  mother_name: string | null;
  zip: string | null;
  street: string | null;
  number: string | null;
  complement: string | null;
  district: string | null;
  city: string | null;
  state: string | null;
  updated_at: string;
}

export interface ProfileInput {
  personType: PersonType;
  document: string; // CPF ou CNPJ, com ou sem máscara
  legalName: string; // razão social (PJ) ou nome completo (PF)
  responsibleName: string;
  birthDate: string; // AAAA-MM-DD
  motherName: string;
  phone: string;
  zip: string;
  street: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  state: string;
}

export { UF_LIST } from '../uf';

const digits = (v: string | null | undefined) => (v ?? '').replace(/\D/g, '');
const clean = (v: string | null | undefined) => (v ?? '').trim();

/** Valida o documento conforme o tipo de conta. Lança erro com mensagem para o usuário. */
export function assertDocumentFor(personType: PersonType, document: string): string {
  const d = digits(document);
  if (personType === 'pf') {
    if (d.length !== 11) throw new AppError('Informe um CPF com 11 números.');
    if (!isValidCpf(d)) throw new AppError('CPF inválido. Confira os números.');
  } else {
    if (d.length !== 14) throw new AppError('Informe um CNPJ com 14 números.');
    if (!isValidCnpj(d)) throw new AppError('CNPJ inválido. Confira os números.');
  }
  return d;
}

function isoDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v && d.getTime() < Date.now();
}

function adult(v: string): boolean {
  const [y, m, d] = v.split('-').map(Number);
  const now = new Date();
  let age = now.getUTCFullYear() - y;
  if (now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d)) age -= 1;
  return age >= 18;
}

/** Valida os campos preenchidos (vazios são aceitos aqui; a completude é checada no envio para análise). */
export function validateProfileFields(input: ProfileInput): void {
  if (input.document && clean(input.document)) assertDocumentFor(input.personType, input.document);
  if (clean(input.legalName).length > 120) throw new AppError('Razão social muito longa.');
  if (clean(input.responsibleName) && (clean(input.responsibleName).length < 5 || clean(input.responsibleName).length > 120)) {
    throw new AppError('Nome completo inválido (5 a 120 caracteres).');
  }
  if (clean(input.birthDate)) {
    if (!isoDate(clean(input.birthDate))) throw new AppError('Data de nascimento inválida.');
    if (!adult(clean(input.birthDate))) throw new AppError('O responsável precisa ter 18 anos ou mais.');
  }
  if (clean(input.motherName) && (clean(input.motherName).length < 5 || clean(input.motherName).length > 120)) {
    throw new AppError('Nome da mãe inválido.');
  }
  const phone = digits(input.phone);
  if (phone && (phone.length < 10 || phone.length > 11)) throw new AppError('Telefone inválido. Use DDD + número.');
  if (digits(input.zip) && digits(input.zip).length !== 8) throw new AppError('CEP inválido (8 números).');
  if (clean(input.state) && !UF_LIST.includes(clean(input.state).toUpperCase())) throw new AppError('UF inválida.');
  for (const [label, v, max] of [
    ['Rua', input.street, 120],
    ['Número', input.number, 12],
    ['Complemento', input.complement, 60],
    ['Bairro', input.district, 80],
    ['Cidade', input.city, 80],
  ] as const) {
    if (clean(v).length > max) throw new AppError(`${label} muito longo.`);
  }
}

export async function getProfile(merchantId: string): Promise<ProfileRow | null> {
  return (await db().first<ProfileRow>('SELECT * FROM merchant_profiles WHERE merchant_id = ?', [merchantId])) ?? null;
}

/** Salva os dados do cadastro. Grava também razão social e CPF/CNPJ na loja, que a análise usa. */
export async function saveProfile(merchant: MerchantRow, input: ProfileInput, actorId: string | null): Promise<void> {
  validateProfileFields(input);
  const document = clean(input.document) ? digits(input.document) : null;
  const legalName = clean(input.legalName) || clean(input.responsibleName) || null;
  const phone = digits(input.phone) || null;
  const now = nowIso();
  await db().run(
    'UPDATE merchants SET document = ?, legal_name = ?, phone = ?, updated_at = ? WHERE id = ?',
    [seal(document, 'document'), legalName, seal(phone, 'phone'), now, merchant.id],
  );
  await db().run(
    `INSERT INTO merchant_profiles (merchant_id, person_type, responsible_name, birth_date, mother_name, zip, street, number,
       complement, district, city, state, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(merchant_id) DO UPDATE SET person_type = excluded.person_type, responsible_name = excluded.responsible_name,
       birth_date = excluded.birth_date, mother_name = excluded.mother_name, zip = excluded.zip, street = excluded.street,
       number = excluded.number, complement = excluded.complement, district = excluded.district, city = excluded.city,
       state = excluded.state, updated_at = excluded.updated_at`,
    [
      merchant.id,
      input.personType,
      clean(input.responsibleName) || null,
      seal(clean(input.birthDate) || null, 'birth_date'),
      seal(clean(input.motherName) || null, 'mother_name'),
      digits(input.zip) || null,
      seal(clean(input.street) || null, 'street'),
      seal(clean(input.number) || null, 'number'),
      seal(clean(input.complement) || null, 'complement'),
      clean(input.district) || null,
      clean(input.city) || null,
      clean(input.state).toUpperCase() || null,
      now,
    ],
  );
  await audit({ merchantId: merchant.id, actorType: 'merchant', actorId, action: 'merchant.profile_updated' });
}

/** Tipo da conta: o gravado no cadastro; contas antigas sem tipo usam o tamanho do documento. */
export function resolvePersonType(merchant: Pick<MerchantRow, 'document'>, profile: Pick<ProfileRow, 'person_type'> | null): PersonType {
  return personTypeFrom(merchant.document, profile?.person_type ?? null);
}

/** Lista o que ainda falta para enviar o cadastro para análise. CPF/CNPJ vem do cadastro e não é pedido aqui. */
export function missingProfileFields(merchant: Pick<MerchantRow, 'document' | 'legal_name' | 'phone' | 'brand_name'>, profile: ProfileRow | null): string[] {
  const missing: string[] = [];
  const p = profile ?? ({} as Partial<ProfileRow>);
  const isPJ = resolvePersonType(merchant, profile) === 'pj';
  if (!merchant.brand_name) missing.push('Nome da marca');
  if (!merchant.document) missing.push(isPJ ? 'CNPJ' : 'CPF');
  if (isPJ && !merchant.legal_name) missing.push('Razão social');
  if (!p.responsible_name) missing.push(isPJ ? 'Nome do representante legal' : 'Nome completo');
  if (!p.birth_date) missing.push('Data de nascimento');
  if (!isPJ && !p.mother_name) missing.push('Nome da mãe');
  if (!merchant.phone) missing.push('Telefone');
  if (!p.zip) missing.push('CEP');
  if (!p.street) missing.push('Rua');
  if (!p.number) missing.push('Número');
  if (!p.district) missing.push('Bairro');
  if (!p.city) missing.push('Cidade');
  if (!p.state) missing.push('UF');
  return missing;
}

/** Documentos obrigatórios que ainda não foram enviados ou foram rejeitados. */
export function missingDocuments(items: KycItem[]): string[] {
  return items.filter((i) => i.required && (i.state === 'missing' || i.state === 'rejected')).map((i) => i.label);
}

export type StepState = 'done' | 'current' | 'pending' | 'rejected';
export interface ProgressStep {
  label: string;
  state: StepState;
  detail: string;
}

/** Etapas do andamento do cadastro, para o lojista acompanhar. */
export function cadastroProgress(merchant: MerchantRow, profile: ProfileRow | null, items: KycItem[]): ProgressStep[] {
  const profileMissing = missingProfileFields(merchant, profile);
  const isPJ = resolvePersonType(merchant, profile) === 'pj';
  const docsMissing = missingDocuments(items);
  const dataDone = profileMissing.length === 0;
  const docsDone = docsMissing.length === 0 && items.every((i) => !i.required || i.state !== 'missing');
  const s = merchant.status;

  const analysis: ProgressStep =
    s === 'under_review'
      ? { label: 'Análise da equipe', state: 'current', detail: 'Em análise. A equipe confere os dados e documentos.' }
      : s === 'approved' || s === 'suspended'
        ? { label: 'Análise da equipe', state: 'done', detail: 'Análise concluída.' }
        : s === 'rejected'
          ? { label: 'Análise da equipe', state: 'rejected', detail: merchant.status_reason ? `Reprovado: ${merchant.status_reason}` : 'Reprovado. Corrija os dados e envie novamente.' }
          : { label: 'Análise da equipe', state: 'pending', detail: 'Começa quando os dados e documentos estiverem completos.' };

  const approved: ProgressStep =
    s === 'approved'
      ? { label: 'Conta aprovada', state: 'done', detail: 'Cobranças e saques liberados.' }
      : s === 'suspended'
        ? { label: 'Conta aprovada', state: 'rejected', detail: 'Conta suspensa. Fale com o suporte.' }
        : { label: 'Conta aprovada', state: 'pending', detail: 'Liberação das cobranças e saques.' };

  return [
    { label: 'Conta criada', state: 'done', detail: 'Acesso ao painel criado.' },
    {
      label: isPJ ? 'Dados da empresa e endereço' : 'Dados pessoais e endereço',
      state: dataDone ? 'done' : 'current',
      detail: dataDone ? 'Dados e endereço preenchidos.' : `Falta preencher: ${profileMissing.join(', ')}.`,
    },
    {
      label: 'Documentos',
      state: docsDone ? 'done' : 'current',
      detail: docsDone ? 'Documentos enviados.' : `Falta enviar: ${docsMissing.join(', ') || 'documentos obrigatórios'}.`,
    },
    analysis,
    approved,
  ];
}

/**
 * Envia o cadastro para análise assim que dados e documentos obrigatórios estiverem completos.
 * Só age em cadastros "incompletos" ou "reprovados". Documento rejeitado precisa ser reenviado antes.
 */
/**
 * Envia o cadastro para análise. Só envia com todos os dados e documentos obrigatórios enviados.
 * Chamado pelo botão "Salvar e enviar para análise"; nunca automaticamente.
 */
/** Lista o que falta para o cadastro ir para análise (dados, endereço, documentos). */
/** O que falta para o cadastro ir para análise, com os dados já lidos do banco. */
export function missingItems(merchant: MerchantRow, profile: ProfileRow | null, items: KycItem[]): string[] {
  return [...missingProfileFields(merchant, profile), ...missingDocuments(items).map((d) => `documento: ${d}`)];
}

async function missingForReview(merchantId: string): Promise<{ merchant: MerchantRow; missing: string[] }> {
  const merchant = await db().first<MerchantRow>('SELECT * FROM merchants WHERE id = ?', [merchantId]);
  if (!merchant) throw new AppError('Loja não encontrada.', 404, 'not_found');
  const [profile, items] = await Promise.all([getProfile(merchantId), getKycItems(merchant)]);
  return { merchant, missing: missingItems(merchant, profile, items) };
}

export async function sendForReview(merchantId: string): Promise<void> {
  const { merchant, missing } = await missingForReview(merchantId);
  if (!['incomplete', 'rejected'].includes(merchant.status)) {
    throw new AppError('Este cadastro já foi enviado e está em análise ou aprovado.', 409, 'invalid_state');
  }
  if (missing.length) throw new AppError(`Falta preencher: ${missing.join(', ')}.`, 409, 'incomplete');
  await submitForReview(merchant);
}

/**
 * Envio automático: assim que o cadastro estiver completo (dados, endereço e documentos),
 * vai para análise sem clique extra. Retorna false se ainda faltar algo ou se já foi enviado.
 */
export async function autoSubmitIfComplete(
  merchantId: string,
  statuses: MerchantRow['status'][] = ['incomplete', 'rejected'],
): Promise<boolean> {
  const { merchant, missing } = await missingForReview(merchantId);
  if (!statuses.includes(merchant.status) || missing.length) return false;
  await submitForReview(merchant);
  return true;
}

/**
 * Varredura: envia para análise todo cadastro incompleto que já está completo.
 * Vale para cadastros antigos e novos. Roda ao abrir as áreas admin e seller e no cron diário.
 */
export async function submitAllComplete(): Promise<number> {
  const rows = await db().all<{ id: string }>("SELECT id FROM merchants WHERE status = 'incomplete'");
  let sent = 0;
  for (const row of rows) {
    try {
      if (await autoSubmitIfComplete(row.id, ['incomplete'])) sent++;
    } catch {
      // Um cadastro com problema não impede os outros de seguirem.
    }
  }
  return sent;
}

let lastSweep = 0;
/** A mesma varredura, depois da resposta e no máximo uma vez por minuto por instância: a página não espera por ela. */
export async function submitCompleteSoon(): Promise<void> {
  if (Date.now() - lastSweep < 60_000) return;
  lastSweep = Date.now();
  await runAfterResponse(submitAllComplete);
}

/** Campos da loja editados junto com o cadastro: marca, site e chave Pix para saques. */
export async function saveStoreFields(merchantId: string, input: { brandName: string; website: string; pixKey: string }): Promise<void> {
  const brandName = input.brandName.trim();
  const website = input.website.trim();
  const pixKey = input.pixKey.trim();
  if (brandName.length < 2 || brandName.length > 80) throw new AppError('Nome da marca inválido (2 a 80 caracteres).');
  if (website && !/^https?:\/\/[^\s]+$/.test(website)) throw new AppError('O site deve começar com http:// ou https://.');
  if (pixKey.length > 77) throw new AppError('Chave Pix muito longa.');
  await db().run(
    'UPDATE merchants SET brand_name = ?, website = ?, withdrawal_pix_key = ?, updated_at = ? WHERE id = ?',
    [brandName, website || null, seal(pixKey || null, 'withdrawal_pix_key'), nowIso(), merchantId],
  );
}

/** Dados só podem ser alterados enquanto o cadastro não está em análise ou aprovado. */
export function assertEditable(merchant: Pick<MerchantRow, 'status'>): void {
  if (merchant.status === 'under_review') throw new AppError('Seu cadastro está em análise. Para alterar dados, fale com o suporte.', 409, 'locked');
  if (merchant.status === 'approved') throw new AppError('Conta aprovada. Para alterar dados, fale com o suporte.', 409, 'locked');
}
