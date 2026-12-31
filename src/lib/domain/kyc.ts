import crypto from 'node:crypto';
import path from 'node:path';
import { db } from '../db';
import { seal } from '../vault';
import { AppError, newId, nowIso } from '../util';
import { audit } from './audit';
import type { MerchantRow } from '../types';

export const KYC_KINDS = {
  doc_frente: { label: 'Frente do documento', hint: 'CNH, RG ou passaporte. Foto inteira, legível e sem reflexo. Para empresa, do titular.' },
  doc_verso: { label: 'Verso do documento', hint: 'Foto do verso, inteiro e legível. Em passaporte, envie novamente a página com a foto.' },
  selfie_documento: { label: 'Selfie segurando o documento', hint: 'Rosto visível, sem óculos escuros, boné ou máscara, segurando o documento ao lado do rosto.' },
  contrato_social: { label: 'Contrato social ou CCMEI', hint: 'Contrato social atualizado ou Certificado da Condição de MEI. Só para empresa.' },
  // Tipos antigos: continuam aceitos no banco para não perder arquivos já enviados. Não são mais pedidos.
  identidade: { label: 'Documento de identidade (antigo)', hint: 'Substituído por frente e verso do documento.' },
  selfie: { label: 'Selfie (antigo)', hint: 'Substituído por selfie segurando o documento.' },
  cartao_cnpj: { label: 'Cartão CNPJ (antigo)', hint: 'Não é mais pedido.' },
  comprovante_endereco: { label: 'Comprovante de endereço (antigo)', hint: 'Não é mais pedido.' },
} as const;
export type KycKind = keyof typeof KYC_KINDS;
export const KYC_KIND_IDS = Object.keys(KYC_KINDS) as KycKind[];

export const KYC_MAX_BYTES = 1024 * 1024;
const CHUNK_CHARS = 45_000; // base64; mantém cada linha bem abaixo do limite de instrução do D1

/** Tipo da conta: o informado no cadastro; sem ele (contas antigas), 14 dígitos = PJ. */
export function personTypeFrom(document: string | null | undefined, personType?: 'pf' | 'pj' | null): 'pf' | 'pj' {
  if (personType) return personType;
  return (document ?? '').replace(/\D/g, '').length === 14 ? 'pj' : 'pf';
}

/**
 * Documentos pedidos por tipo de conta (todos obrigatórios):
 * PF: frente e verso do documento com foto (CNH, RG ou passaporte) e selfie segurando o documento.
 * PJ: contrato social ou CCMEI, frente e verso do documento do titular e selfie segurando o documento.
 * Nenhum tipo pede comprovante de endereço.
 */
export function requiredKinds(merchant: Pick<MerchantRow, 'document'>, personType?: 'pf' | 'pj' | null): KycKind[] {
  return personTypeFrom(merchant.document, personType) === 'pj'
    ? ['contrato_social', 'doc_frente', 'doc_verso', 'selfie_documento']
    : ['doc_frente', 'doc_verso', 'selfie_documento'];
}

/** Identifica o tipo pelo conteúdo (assinatura do arquivo), não pela extensão enviada. */
export function detectMime(bytes: Buffer): 'application/pdf' | 'image/jpeg' | 'image/png' | null {
  if (bytes.length >= 4 && bytes.subarray(0, 4).toString('latin1') === '%PDF') return 'application/pdf';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  return null;
}

export function safeFilename(name: string): string {
  const base = path.basename(name || 'documento').replace(/[\u0000-\u001f\u007f<>"'`\\]/g, '').trim();
  return (base || 'documento').slice(0, 120);
}

export type KycState = 'missing' | 'pending' | 'approved' | 'rejected';

export interface KycItem {
  kind: KycKind;
  label: string;
  hint: string;
  required: boolean;
  state: KycState;
  file: { id: string; filename: string; status: string; reviewNote: string | null; createdAt: string; sizeBytes: number; mime: string } | null;
}

interface FileRow {
  id: string;
  kind: string;
  filename: string;
  status: string;
  review_note: string | null;
  created_at: string;
  size_bytes: number;
  mime: string;
}

/** Último arquivo de cada tipo define o estado daquele item. Mostra os pedidos e, se existirem, os antigos já enviados. */
export async function getKycItems(merchant: Pick<MerchantRow, 'id' | 'document'>): Promise<KycItem[]> {
  const [profile, rows] = await Promise.all([
    db().first<{ person_type: 'pf' | 'pj' }>('SELECT person_type FROM merchant_profiles WHERE merchant_id = ?', [merchant.id]),
    db().all<FileRow>(
      `SELECT id, kind, filename, status, review_note, created_at, size_bytes, mime FROM kyc_files
       WHERE merchant_id = ? ORDER BY created_at DESC, rowid DESC`,
      [merchant.id],
    ),
  ]);
  const required = requiredKinds(merchant, profile?.person_type ?? null);
  return KYC_KIND_IDS.filter((kind) => required.includes(kind) || rows.some((r) => r.kind === kind)).map((kind) => {
    const latest = rows.find((r) => r.kind === kind) ?? null;
    return {
      kind,
      label: KYC_KINDS[kind].label,
      hint: KYC_KINDS[kind].hint,
      required: required.includes(kind),
      state: latest ? (latest.status as KycState) : 'missing',
      file: latest
        ? { id: latest.id, filename: latest.filename, status: latest.status, reviewNote: latest.review_note, createdAt: latest.created_at, sizeBytes: latest.size_bytes, mime: latest.mime }
        : null,
    };
  });
}

/** Todos os documentos obrigatórios foram enviados (podem estar pendentes de análise). */
export function isKycComplete(items: KycItem[]): boolean {
  return items.every((i) => !i.required || i.state !== 'missing');
}

/** Todos os documentos obrigatórios foram aprovados pela equipe. */
export function isKycApproved(items: KycItem[]): boolean {
  return items.every((i) => !i.required || i.state === 'approved');
}

export async function assertKycComplete(merchant: Pick<MerchantRow, 'id' | 'document'>): Promise<void> {
  const items = await getKycItems(merchant);
  const missing = items.filter((i) => i.required && i.state === 'missing').map((i) => i.label);
  if (missing.length) {
    throw new AppError(`Envie os documentos obrigatórios antes de enviar para análise: ${missing.join(', ')}.`, 409, 'kyc_missing');
  }
}

/**
 * Aprova de uma vez os documentos pendentes do cadastro (o mais recente de cada tipo).
 * Cada aprovação gera o registro normal de auditoria. Documento faltando ou rejeitado não é aprovado aqui.
 */
export async function approvePendingKyc(merchantId: string, adminId: string): Promise<number> {
  const merchant = await db().first<Pick<MerchantRow, 'id' | 'document'>>('SELECT id, document FROM merchants WHERE id = ?', [merchantId]);
  if (!merchant) throw new AppError('Loja não encontrada.', 404, 'not_found');
  const items = await getKycItems(merchant);
  let approved = 0;
  for (const item of items) {
    if (item.state === 'pending' && item.file) {
      await reviewKycFile(item.file.id, 'approve', adminId);
      approved++;
    }
  }
  return approved;
}

export async function assertKycApproved(merchantId: string): Promise<void> {
  const merchant = await db().first<Pick<MerchantRow, 'id' | 'document'>>('SELECT id, document FROM merchants WHERE id = ?', [merchantId]);
  if (!merchant) throw new AppError('Loja não encontrada.', 404, 'not_found');
  const items = await getKycItems(merchant);
  const pending = items.filter((i) => i.required && i.state !== 'approved').map((i) => `${i.label} (${i.state === 'missing' ? 'não enviado' : i.state === 'pending' ? 'aguardando análise' : 'rejeitado'})`);
  if (pending.length) {
    throw new AppError(`Documentos obrigatórios sem aprovação: ${pending.join('; ')}.`, 409, 'kyc_not_approved');
  }
}

export async function uploadKycFile(
  merchant: Pick<MerchantRow, 'id' | 'document'>,
  kindInput: string,
  filenameInput: string,
  bytes: Buffer,
  actorId: string,
  via: 'painel' | 'celular' = 'painel',
): Promise<string> {
  if (!(KYC_KIND_IDS as string[]).includes(kindInput)) throw new AppError('Tipo de documento inválido.', 400, 'invalid_kind');
  const kind = kindInput as KycKind;
  if (bytes.length === 0) throw new AppError('Arquivo vazio.', 400, 'empty_file');
  if (bytes.length > KYC_MAX_BYTES) throw new AppError('Arquivo acima de 1 MB. Envie uma foto menor ou um PDF comprimido.', 413, 'file_too_large');
  const mime = detectMime(bytes);
  if (!mime) throw new AppError('Formato não aceito. Envie PDF, JPG ou PNG.', 415, 'invalid_type');
  const profile = await db().first<{ person_type: 'pf' | 'pj' }>('SELECT person_type FROM merchant_profiles WHERE merchant_id = ?', [merchant.id]);
  if (!requiredKinds(merchant, profile?.person_type ?? null).includes(kind)) {
    throw new AppError('Este documento não se aplica ao seu tipo de conta.', 400, 'kind_not_applicable');
  }

  const b64 = bytes.toString('base64');
  const chunks: string[] = [];
  for (let i = 0; i < b64.length; i += CHUNK_CHARS) chunks.push(b64.slice(i, i + CHUNK_CHARS));

  const id = newId('kyc');
  const now = nowIso();
  const sha = crypto.createHash('sha256').update(bytes).digest('hex');
  await db().run(
    `INSERT INTO kyc_files (id, merchant_id, kind, filename, mime, size_bytes, sha256, chunks, status, uploaded_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
    [id, merchant.id, kind, safeFilename(filenameInput), mime, bytes.length, sha, chunks.length, actorId, now],
  );
  try {
    // Seis partes por vez: uma foto grava em poucos segundos. Espera o grupo inteiro antes de seguir,
    // para nenhuma parte ser gravada depois da limpeza abaixo.
    for (let from = 0; from < chunks.length; from += 6) {
      const group = await Promise.allSettled(
        chunks.slice(from, from + 6).map((data, i) => db().run('INSERT INTO kyc_chunks (file_id, seq, data) VALUES (?, ?, ?)', [id, from + i, seal(data, 'data')])),
      );
      const failed = group.find((r) => r.status === 'rejected');
      if (failed) throw (failed as PromiseRejectedResult).reason;
    }
  } catch (err) {
    // Não deixa arquivo pela metade: remove o que foi gravado.
    await db().run('DELETE FROM kyc_chunks WHERE file_id = ?', [id]);
    await db().run('DELETE FROM kyc_files WHERE id = ?', [id]);
    throw err;
  }
  await audit({
    merchantId: merchant.id,
    actorType: 'merchant',
    actorId,
    action: 'kyc.uploaded',
    target: id,
    details: { kind, mime, sizeBytes: bytes.length, via },
  });
  return id;
}

/** Envios por loja em 24 horas: sobra para refazer fotos e impede encher o banco. */
export const KYC_UPLOADS_PER_DAY = 40;

/** Envio feito pelo seller, no painel ou pelo QR Code: só com o cadastro aberto, e sem trocar documento já aprovado. */
export async function submitKycFile(
  merchant: Pick<MerchantRow, 'id' | 'document' | 'status'>,
  kind: string,
  filename: string,
  bytes: Buffer,
  actorId: string,
  via: 'painel' | 'celular' = 'painel',
): Promise<KycItem[]> {
  if (!['incomplete', 'rejected'].includes(merchant.status)) {
    throw new AppError('Os documentos estão travados enquanto a equipe analisa o cadastro.', 409, 'locked');
  }
  const [items, sent] = await Promise.all([
    getKycItems(merchant),
    db().first<{ n: number }>('SELECT COUNT(*) AS n FROM kyc_files WHERE merchant_id = ? AND created_at > ?', [merchant.id, new Date(Date.now() - 86_400_000).toISOString()]),
  ]);
  if (items.some((i) => i.kind === kind && i.state === 'approved')) throw new AppError('Este documento já foi aprovado.', 409, 'already_approved');
  if (Number(sent?.n ?? 0) >= KYC_UPLOADS_PER_DAY) throw new AppError('Você enviou muitos arquivos hoje. Tente amanhã ou fale com o suporte.', 429, 'too_many_files');
  await uploadKycFile(merchant, kind, filename, bytes, actorId, via);
  return getKycItems(merchant);
}

export async function readKycFile(fileId: string): Promise<{ filename: string; mime: string; sha256: string; bytes: Buffer; merchantId: string } | null> {
  const meta = await db().first<{ filename: string; mime: string; sha256: string; merchant_id: string; chunks: number }>(
    'SELECT filename, mime, sha256, merchant_id, chunks FROM kyc_files WHERE id = ?',
    [fileId],
  );
  if (!meta) return null;
  const parts = await db().all<{ data: string }>('SELECT data FROM kyc_chunks WHERE file_id = ? ORDER BY seq', [fileId]);
  if (parts.length !== meta.chunks) throw new AppError('Arquivo incompleto no armazenamento.', 500, 'kyc_corrupt');
  const bytes = Buffer.from(parts.map((p) => p.data).join(''), 'base64');
  return { filename: meta.filename, mime: meta.mime, sha256: meta.sha256, bytes, merchantId: meta.merchant_id };
}

export async function reviewKycFile(fileId: string, op: 'approve' | 'reject', adminId: string, note?: string): Promise<void> {
  const f = await db().first<{ merchant_id: string; status: string; kind: string }>('SELECT merchant_id, status, kind FROM kyc_files WHERE id = ?', [fileId]);
  if (!f) throw new AppError('Documento não encontrado.', 404, 'not_found');
  if (f.status !== 'pending') throw new AppError('Este documento já foi analisado.', 409, 'invalid_state');
  const reason = note?.trim() || null;
  if (op === 'reject' && !reason) throw new AppError('Informe o motivo da rejeição para o lojista.', 400, 'reason_required');
  const status = op === 'approve' ? 'approved' : 'rejected';
  const result = await db().run(
    `UPDATE kyc_files SET status = ?, review_note = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ? AND status = 'pending'`,
    [status, reason, adminId, nowIso(), fileId],
  );
  if (result.changes === 0) throw new AppError('Documento alterado por outra ação. Recarregue a página.', 409, 'conflict');
  await audit({ merchantId: f.merchant_id, actorType: 'admin', actorId: adminId, action: `kyc.${status}`, target: fileId, details: { kind: f.kind, note: reason } });
  // Documento reprovado com o cadastro em análise: o cadastro volta para "rejeitado" com o motivo,
  // para o seller ver o motivo e reenviar o documento. Ao completar, volta sozinho para análise.
  if (op === 'reject') {
    const label = KYC_KINDS[f.kind as keyof typeof KYC_KINDS]?.label ?? f.kind;
    const changed = await db().run(
      `UPDATE merchants SET status = 'rejected', status_reason = ?, updated_at = ? WHERE id = ? AND status = 'under_review'`,
      [`Documento reprovado (${label}): ${reason}`, nowIso(), f.merchant_id],
    );
    if (changed.changes > 0) {
      await audit({ merchantId: f.merchant_id, actorType: 'admin', actorId: adminId, action: 'merchant.rejected_by_document', target: fileId, details: { kind: f.kind, note: reason } });
    }
  }
}

/**
 * Pedido de correção da equipe: devolve o cadastro com o motivo. `wrong` traz as fotos a refazer e, se for o caso, "dados".
 * O seller corrige e o cadastro volta sozinho para a fila.
 */
export async function askForFix(merchantId: string, wrong: string[], note: string, adminId: string): Promise<void> {
  const reason = note.trim();
  if (reason.length < 3) throw new AppError('Escreva o motivo. O seller vê esse texto.', 400, 'reason_required');
  const merchant = await db().first<Pick<MerchantRow, 'id' | 'document' | 'status'>>('SELECT id, document, status FROM merchants WHERE id = ?', [merchantId]);
  if (!merchant) throw new AppError('Loja não encontrada.', 404, 'not_found');
  if (merchant.status !== 'under_review') throw new AppError('Este cadastro já foi analisado.', 409, 'invalid_state');
  // Só fotos desta loja que ainda esperam análise: o resto do que vier no pedido é ignorado.
  const photos = (await getKycItems(merchant)).filter((i) => i.file && i.state === 'pending' && wrong.includes(i.file.id));
  const labels = [...photos.map((i) => i.label), ...(wrong.includes('dados') ? ['Dados do cadastro'] : [])];
  if (!labels.length) throw new AppError('Marque o que precisa corrigir.', 400, 'nothing_selected');
  for (const item of photos) await reviewKycFile(item.file!.id, 'reject', adminId, reason);
  await db().run(
    "UPDATE merchants SET status = 'rejected', status_reason = ?, updated_at = ? WHERE id = ? AND status IN ('under_review', 'rejected')",
    [`Corrigir (${labels.join(', ')}): ${reason}`, nowIso(), merchantId],
  );
  await audit({ merchantId, actorType: 'admin', actorId: adminId, action: 'merchant.fix_requested', target: merchantId, details: { items: labels, note: reason } });
}
