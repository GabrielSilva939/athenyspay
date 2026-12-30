'use server';

import { redirect } from 'next/navigation';
import { requireAdmin, setOneTimeSecret } from '@/lib/auth';
import { confirmWithCode } from '@/lib/domain/hub';
import { createAdmin, deleteAdmin, setAdminRestricted } from '@/lib/domain/admins';
import { errorMessage } from '@/lib/util';

const str = (fd: FormData, key: string) => String(fd.get(key) ?? '').trim();
const EQUIPE = '/login/hub/equipe';

export async function createAdminAction(fd: FormData) {
  try {
    const actor = await requireAdmin();
    await confirmWithCode(actor.id, str(fd, 'code'));
    const created = await createAdmin(actor.id, { email: str(fd, 'email'), name: str(fd, 'name') });
    // A senha aparece uma única vez, em cookie de 60 segundos. Não fica no banco nem na URL.
    await setOneTimeSecret('admin_password', `${created.email}|${created.password}`, '/login/hub');
  } catch (err) {
    redirect(`${EQUIPE}?erro=${encodeURIComponent(errorMessage(err))}`);
  }
  redirect(`${EQUIPE}?ok=${encodeURIComponent('Conta criada. Copie a senha agora: ela não será mostrada de novo.')}`);
}

export async function setRestrictedAction(fd: FormData) {
  try {
    const actor = await requireAdmin();
    await confirmWithCode(actor.id, str(fd, 'code'));
    await setAdminRestricted(actor.id, str(fd, 'id'), str(fd, 'restricted') === '1');
  } catch (err) {
    redirect(`${EQUIPE}?erro=${encodeURIComponent(errorMessage(err))}`);
  }
  redirect(`${EQUIPE}?ok=${encodeURIComponent('Acesso atualizado.')}`);
}

export async function deleteAdminAction(fd: FormData) {
  try {
    const actor = await requireAdmin();
    await confirmWithCode(actor.id, str(fd, 'code'));
    await deleteAdmin(actor.id, str(fd, 'id'));
  } catch (err) {
    redirect(`${EQUIPE}?erro=${encodeURIComponent(errorMessage(err))}`);
  }
  redirect(`${EQUIPE}?ok=${encodeURIComponent('Conta excluída.')}`);
}
