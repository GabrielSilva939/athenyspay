'use server';

import { redirect } from 'next/navigation';
import { requirePermission } from '@/lib/auth';
import { errorMessage } from '@/lib/util';
import { assertEditable, autoSubmitIfComplete, getProfile, resolvePersonType, saveProfile, saveStoreFields, sendForReview } from '@/lib/domain/profile';

const path = '/dashboard/cadastro';
const str = (fd: FormData, key: string) => String(fd.get(key) ?? '').trim();

/** Salva os dados do cadastro. Se ficar completo, vai para análise automaticamente. */
export async function saveCadastroAction(fd: FormData) {
  let submitted = false;
  try {
    const { user, merchant } = await requirePermission('settings.manage');
    assertEditable(merchant);
    const existing = await getProfile(merchant.id);
    await saveProfile(
      merchant,
      {
        personType: resolvePersonType(merchant, existing),
        // CPF/CNPJ informado no cadastro não muda aqui. Só é gravado quando a conta antiga não tinha.
        document: merchant.document ? merchant.document : str(fd, 'document'),
        legalName: str(fd, 'legal_name'),
        responsibleName: str(fd, 'responsible_name'),
        birthDate: str(fd, 'birth_date'),
        motherName: str(fd, 'mother_name'),
        phone: str(fd, 'phone'),
        zip: str(fd, 'zip'),
        street: str(fd, 'street'),
        number: str(fd, 'number'),
        complement: str(fd, 'complement'),
        district: str(fd, 'district'),
        city: str(fd, 'city'),
        state: str(fd, 'state'),
      },
      user.id,
    );
    await saveStoreFields(merchant.id, {
      brandName: str(fd, 'brand_name'),
      website: str(fd, 'website'),
      pixKey: str(fd, 'withdrawal_pix_key'),
    });
    submitted = await autoSubmitIfComplete(merchant.id);
  } catch (err) {
    redirect(`${path}?erro=${encodeURIComponent(errorMessage(err))}#dados`);
  }
  if (submitted) redirect(`${path}/em-analise`);
  redirect(`${path}?ok=${encodeURIComponent('Dados salvos.')}#dados`);
}

/** Botão "Salvar e enviar para análise": confere tudo e, se estiver completo, abre a página de análise. */
export async function submitCadastroAction() {
  try {
    const { merchant } = await requirePermission('settings.manage');
    await sendForReview(merchant.id);
  } catch (err) {
    redirect(`${path}?erro=${encodeURIComponent(errorMessage(err))}#documentos`);
  }
  redirect(`${path}/em-analise`);
}
