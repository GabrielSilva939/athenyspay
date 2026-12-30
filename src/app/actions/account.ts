'use server';

import { redirect } from 'next/navigation';
import { createHubSession, createSession, destroySession, deleteUserSessions, entryContext, getAdminSession, getCurrentUser, SESSION_COOKIE } from '@/lib/auth';
import { changePassword, updateDisplayName } from '@/lib/domain/account';
import { errorMessage } from '@/lib/util';

const str = (fd: FormData, key: string) => String(fd.get(key) ?? '');

/**
 * Troca de senha para lojista ('merchant') e administrador ('admin').
 * Depois de trocar, todas as outras sessões da conta são encerradas; a atual continua válida.
 */
export async function changePasswordAction(fd: FormData) {
  const area = str(fd, 'area') === 'admin' ? 'admin' : 'merchant';
  const back = area === 'admin' ? '/login/hub/conta' : '/dashboard/cadastro';
  try {
    const user = area === 'admin' ? await getAdminSession() : await getCurrentUser();
    if (!user) redirect(area === 'admin' ? '/login/hub/entrar' : '/login');
    await changePassword(user.id, str(fd, 'current_password'), str(fd, 'new_password'), str(fd, 'confirm_password'));
    await deleteUserSessions(user.id);
    if (area === 'admin') await createHubSession(user.id, await entryContext());
    else await createSession(user.id, SESSION_COOKIE);
  } catch (err) {
    redirect(`${back}?erro=${encodeURIComponent(errorMessage(err))}`);
  }
  redirect(`${back}?ok=${encodeURIComponent('Senha alterada com sucesso.')}`);
}

export async function updateDisplayNameAction(fd: FormData) {
  try {
    const admin = await getAdminSession();
    if (!admin) redirect('/login/hub/entrar');
    await updateDisplayName(admin.id, str(fd, 'name'));
  } catch (err) {
    redirect(`/login/hub/conta?erro=${encodeURIComponent(errorMessage(err))}`);
  }
  redirect(`/login/hub/conta?ok=${encodeURIComponent('Nome atualizado.')}`);
}

export async function signOutEverywhereAction() {
  const user = await getCurrentUser();
  if (user) await deleteUserSessions(user.id);
  await destroySession(SESSION_COOKIE);
  redirect('/login');
}
