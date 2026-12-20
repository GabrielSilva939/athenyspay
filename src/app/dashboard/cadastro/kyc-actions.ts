'use server';

import { redirect } from 'next/navigation';
import { requirePermission } from '@/lib/auth';
import { AppError, errorMessage } from '@/lib/util';
import { KYC_KINDS, requiredKinds, uploadKycFile } from '@/lib/domain/kyc';
import { getProfile, resolvePersonType, sendForReview } from '@/lib/domain/profile';

const path = '/dashboard/cadastro';

/**
 * Botão "Salvar e enviar para análise": envia os arquivos escolhidos em cada documento
 * e, se tudo estiver completo, manda o cadastro para análise.
 */
export async function submitDocumentsAction(fd: FormData) {
  try {
    const { merchant, user } = await requirePermission('settings.manage');
    if (!['incomplete', 'rejected'].includes(merchant.status)) {
      throw new AppError('Os documentos estão travados enquanto a equipe analisa o cadastro.', 409, 'locked');
    }
    const personType = resolvePersonType(merchant, await getProfile(merchant.id));
    const errors: string[] = [];
    for (const kind of requiredKinds(merchant, personType)) {
      const file = fd.get(`file_${kind}`);
      if (!(file instanceof File) || file.size === 0) continue;
      try {
        await uploadKycFile(merchant, kind, file.name, Buffer.from(await file.arrayBuffer()), user.id);
      } catch (err) {
        errors.push(`${KYC_KINDS[kind].label}: ${errorMessage(err)}`);
      }
    }
    if (errors.length) throw new AppError(errors.join(' '));
    await sendForReview(merchant.id);
  } catch (err) {
    redirect(`${path}?erro=${encodeURIComponent(errorMessage(err))}#documentos`);
  }
  redirect(`${path}/em-analise`);
}
