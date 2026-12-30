'use server';

import { redirect } from 'next/navigation';
import { requireAdmin, setOneTimeSecret } from '@/lib/auth';
import { confirmWithCode, HUB } from '@/lib/domain/hub';
import { createHubLink } from '@/lib/domain/hub-door';
import { deleteAdmin, setAdminRestricted } from '@/lib/domain/admins';
import { errorMessage } from '@/lib/util';

const str = (fd: FormData, key: string) => String(fd.get(key) ?? '').trim();
const EQUIPE = `${HUB}/equipe`;

/** O link aparece uma única vez, em cookie de 60 segundos. No banco fica só o hash. */
export async function createInviteAction(fd: FormData) {
  try {
    const actor = await requireAdmin();
    await confirmWithCode(actor.id, str(fd, 'code'));
    await setOneTimeSecret('hub_invite', await createHubLink(actor.id, 'convite'), HUB);
  } catch (err) {
    redirect(`${EQUIPE}?erro=${encodeURIComponent(errorMessage(err))}`);
  }
  redirect(EQUIPE);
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
