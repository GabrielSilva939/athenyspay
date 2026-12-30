'use server';

import { redirect } from 'next/navigation';
import { requireAdmin } from '@/lib/auth';
import { errorMessage, parseBRL } from '@/lib/util';
import { reviewMerchant, updateMerchantFees, type ReviewAction } from '@/lib/domain/merchants';
import { reviewWithdrawal, type WithdrawalAction } from '@/lib/domain/ledger';
import { setPixRouteOn } from '@/lib/domain/pix-route';
import { setSetting } from '@/lib/domain/settings';
import { protectExisting } from '@/lib/domain/encryption';
import { audit } from '@/lib/domain/audit';
import { setMethodTerms } from '@/lib/domain/terms';
import { approvePendingKyc, assertKycApproved, reviewKycFile } from '@/lib/domain/kyc';
import { provisionApprovedMerchant } from '@/lib/domain/provider';

const str = (fd: FormData, key: string) => String(fd.get(key) ?? '').trim();
function fail(path: string, err: unknown): never {
  redirect(`${path}?erro=${encodeURIComponent(errorMessage(err))}`);
}
function back(path: string, ok: string): never {
  redirect(`${path}?ok=${encodeURIComponent(ok)}`);
}

export async function reviewMerchantAction(op: ReviewAction, fd: FormData) {
  const id = str(fd, 'id');
  const path = `/admin/merchants/${id}`;
  try {
    const admin = await requireAdmin();
    if (op === 'approve') {
      // Um clique: aprova os documentos pendentes e depois confere se todos os obrigatórios ficaram aprovados.
      await approvePendingKyc(id, admin.id);
      await assertKycApproved(id);
      // Taxa definida na própria aprovação: aplicada antes de liberar a conta.
      const percentRaw = str(fd, 'fee_percent');
      if (percentRaw) {
        const percent = Number(percentRaw.replace(',', '.'));
        if (!Number.isFinite(percent) || percent < 0 || percent > 100) throw new Error('Taxa percentual inválida (0 a 100).');
        const fixedCents = parseBRL(str(fd, 'fixed_fee') || '0');
        await updateMerchantFees(id, Math.round(percent * 100), fixedCents, admin.id);
      }
    }
    await reviewMerchant(id, op, admin.id, str(fd, 'reason'));
    // Com parceiro configurado, cria a conta de recebimento. Falha aqui não desfaz a aprovação (fica pendente).
    if (op === 'approve') await provisionApprovedMerchant(id).catch(() => undefined);
  } catch (err) {
    fail(path, err);
  }
  back(path, 'Status do cadastro atualizado.');
}

export async function reviewKycAction(fd: FormData) {
  const id = str(fd, 'merchant_id');
  const path = `/admin/merchants/${id}`;
  try {
    const admin = await requireAdmin();
    const op = str(fd, 'op') === 'approve' ? 'approve' : 'reject';
    await reviewKycFile(str(fd, 'file_id'), op, admin.id, str(fd, 'note'));
  } catch (err) {
    fail(path, err);
  }
  back(path, 'Documento analisado.');
}

export async function updateFeesAction(fd: FormData) {
  const id = str(fd, 'id');
  const path = `/admin/merchants/${id}`;
  try {
    const admin = await requireAdmin();
    const percent = Number(str(fd, 'fee_percent').replace(',', '.'));
    if (!Number.isFinite(percent)) throw new Error('Taxa percentual inválida.');
    const fixedCents = parseBRL(str(fd, 'fixed_fee') || '0');
    await updateMerchantFees(id, Math.round(percent * 100), fixedCents, admin.id);
  } catch (err) {
    fail(path, err);
  }
  back(path, 'Taxas atualizadas. Valem para as próximas cobranças.');
}

export async function updateTermsAction(fd: FormData) {
  const id = str(fd, 'id');
  const method = str(fd, 'method');
  const path = `/admin/merchants/${id}`;
  try {
    const admin = await requireAdmin();
    const percent = Number(str(fd, 'fee_percent').replace(',', '.'));
    if (!Number.isFinite(percent)) throw new Error('Taxa percentual inválida.');
    const fixedCents = parseBRL(str(fd, 'fixed_fee') || '0');
    const releaseDays = Number(str(fd, 'release_days') || '0');
    if (!Number.isInteger(releaseDays)) throw new Error('Prazo de liberação inválido (0 a 60 dias).');
    await setMethodTerms(id, method, { feeBps: Math.round(percent * 100), fixedFeeCents: fixedCents, releaseDays }, admin.id);
  } catch (err) {
    fail(path, err);
  }
  back(path, 'Taxas e prazos do método atualizados. Valem para as próximas cobranças.');
}

export async function reviewWithdrawalAction(fd: FormData) {
  const path = '/admin/saques';
  try {
    const admin = await requireAdmin();
    await reviewWithdrawal(str(fd, 'id'), str(fd, 'op') as WithdrawalAction, admin.id, str(fd, 'note'));
  } catch (err) {
    fail(path, err);
  }
  back(path, 'Saque atualizado.');
}

export async function setPixRouteAction(fd: FormData) {
  const path = '/admin/configuracoes';
  const on = str(fd, 'on') === '1';
  try {
    const admin = await requireAdmin();
    await setPixRouteOn(str(fd, 'route'), on, admin.id);
  } catch (err) {
    fail(path, err);
  }
  back(path, on ? 'Adquirente liberada para os vendedores.' : 'Adquirente desligada. Quem usava voltou para a padrão.');
}

/** Cifra os dados sensíveis gravados antes de a chave existir. Repetir não faz mal: só pega o que falta. */
export async function protectDataAction() {
  const path = '/admin/configuracoes';
  let message: string;
  try {
    const admin = await requireAdmin();
    const { converted, left } = await protectExisting();
    await audit({ actorType: 'admin', actorId: admin.id, action: 'data.encrypted', details: { converted, left } });
    message = left ? `${converted} dados criptografados. Faltam ${left}: clique de novo.` : `Pronto: ${converted} dados criptografados e nenhum pendente.`;
  } catch (err) {
    fail(path, err);
  }
  back(path, message);
}

export async function saveSettingsAction(fd: FormData) {
  const path = '/admin/configuracoes';
  try {
    await requireAdmin();
    const ttl = Number(str(fd, 'payment_ttl_minutes'));
    if (!Number.isInteger(ttl) || ttl < 5 || ttl > 1440) throw new Error('Validade do Pix entre 5 e 1440 minutos.');
    const feePercent = Number(str(fd, 'default_fee_percent').replace(',', '.'));
    if (!Number.isFinite(feePercent) || feePercent < 0 || feePercent > 20) throw new Error('Taxa padrão inválida.');
    const fixed = parseBRL(str(fd, 'default_fixed_fee') || '0');
    const pixKey = str(fd, 'pix_key');
    const name = str(fd, 'platform_name');
    if (name.length < 2 || name.length > 60) throw new Error('Nome da plataforma inválido.');

    await setSetting('platform_name', name);
    await setSetting('pix_key', pixKey);
    await setSetting('payment_ttl_minutes', String(ttl));
    await setSetting('default_fee_bps', String(Math.round(feePercent * 100)));
    await setSetting('default_fixed_fee_cents', String(fixed));
  } catch (err) {
    fail(path, err);
  }
  back(path, 'Configurações salvas.');
}
