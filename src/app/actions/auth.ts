'use server';

import { redirect } from 'next/navigation';
import { assertHubDoor, challengeToken, createHubSession, createSession, destroyHubSession, destroySession, entryContext, setChallenge, setOneTimeSecret } from '@/lib/auth';
import { finishHubLogin, HUB, startHubLogin } from '@/lib/domain/hub';
import { acceptInvite, useDeviceLink } from '@/lib/domain/hub-door';
import { loginUser, registerMerchant } from '@/lib/domain/users';
import { errorMessage } from '@/lib/util';

const str = (fd: FormData, key: string) => String(fd.get(key) ?? '');

export async function loginAction(formData: FormData) {
  let userId: string;
  try {
    userId = (await loginUser(str(formData, 'email'), str(formData, 'password'))).id;
  } catch (err) {
    redirect(`/login?erro=${encodeURIComponent(errorMessage(err))}`);
  }
  await createSession(userId);
  redirect('/dashboard');
}

/** Painel da Athenys, etapa 1: e-mail e senha. */
export async function loginAdminAction(formData: FormData) {
  await assertHubDoor();
  let next: string;
  try {
    const ctx = await entryContext();
    const { token, userId } = await startHubLogin(str(formData, 'email'), str(formData, 'password'), ctx);
    if (token) await setChallenge(token);
    else await createHubSession(userId, ctx);
    next = token ? `${HUB}/codigo` : HUB;
  } catch (err) {
    redirect(`${HUB}/entrar?erro=${encodeURIComponent(errorMessage(err))}`);
  }
  redirect(next);
}

/** Convite: a pessoa cria a própria conta e já entra. */
export async function acceptInviteAction(formData: FormData) {
  const token = str(formData, 't');
  try {
    const ctx = await entryContext();
    const made = await acceptInvite(token, { email: str(formData, 'email'), name: str(formData, 'name'), password: str(formData, 'password'), confirm: str(formData, 'confirm') }, ctx);
    await createHubSession(made.id, ctx);
  } catch (err) {
    redirect(`${HUB}/convite?t=${encodeURIComponent(token)}&erro=${encodeURIComponent(errorMessage(err))}`);
  }
  redirect(HUB);
}

/** Libera este navegador para ver a tela de entrada. A senha e o código continuam sendo pedidos. */
export async function allowDeviceAction(formData: FormData) {
  const token = str(formData, 't');
  try {
    await useDeviceLink(token, await entryContext());
  } catch (err) {
    redirect(`${HUB}/aparelho?t=${encodeURIComponent(token)}&erro=${encodeURIComponent(errorMessage(err))}`);
  }
  redirect(`${HUB}/entrar?ok=${encodeURIComponent('Aparelho liberado. Agora entre com o seu e-mail e senha.')}`);
}

/** Etapa 2: código do celular. Na primeira vez, liga o aplicativo e mostra os códigos reserva. */
export async function hubCodeAction(formData: FormData) {
  await assertHubDoor();
  let firstTime = false;
  try {
    const ctx = await entryContext();
    const { userId, backupCodes } = await finishHubLogin((await challengeToken()) ?? '', str(formData, 'code'), ctx);
    await setChallenge(null);
    await createHubSession(userId, ctx);
    if (backupCodes) {
      firstTime = true;
      await setOneTimeSecret('backup_codes', backupCodes.join(' '), HUB);
    }
  } catch (err) {
    redirect(`${HUB}/codigo?erro=${encodeURIComponent(errorMessage(err))}`);
  }
  redirect(firstTime ? `${HUB}/seguranca` : HUB);
}

export async function logoutAdminAction() {
  await destroyHubSession();
  redirect(`${HUB}/entrar`);
}

export async function registerAction(formData: FormData) {
  let userId: string;
  try {
    if (str(formData, 'password') !== str(formData, 'password_confirm')) {
      throw new Error('As senhas não coincidem.');
    }
    if (!str(formData, 'terms')) throw new Error('Aceite os termos para continuar.');
    const personType = str(formData, 'person_type') === 'pj' ? 'pj' : 'pf';
    const created = await registerMerchant({
      name: str(formData, 'name'),
      email: str(formData, 'email'),
      password: str(formData, 'password'),
      personType,
      document: str(formData, 'document'),
      legalName: str(formData, 'legal_name'),
      responsibleName: str(formData, 'responsible_name'),
      phone: str(formData, 'phone'),
    });
    userId = created.userId;
  } catch (err) {
    redirect(`/cadastro?erro=${encodeURIComponent(errorMessage(err))}`);
  }
  await createSession(userId);
  redirect(`/dashboard/cadastro?ok=${encodeURIComponent('Conta criada. Envie os documentos no painel para liberar as cobranças.')}`);
}

export async function logoutAction() {
  await destroySession();
  redirect('/login');
}

export async function forgotPasswordAction(formData: FormData) {
  const { emailProviderStatus } = await import('@/lib/email');
  if (!emailProviderStatus().configured) {
    redirect('/esqueci-senha?erro=' + encodeURIComponent('O envio de e-mails ainda não está configurado. Fale com o suporte.'));
  }
  let erro = '';
  try {
    const { requestPasswordReset } = await import('@/lib/domain/password-reset');
    await requestPasswordReset(str(formData, 'email'));
  } catch (err) {
    erro = errorMessage(err);
  }
  redirect(erro ? `/esqueci-senha?erro=${encodeURIComponent(erro)}` : '/esqueci-senha?enviado=1');
}

export async function resetPasswordAction(formData: FormData) {
  const token = str(formData, 't');
  let role: 'admin' | 'merchant';
  try {
    const { resetPassword } = await import('@/lib/domain/password-reset');
    role = await resetPassword(token, str(formData, 'password'), str(formData, 'password_confirm'));
  } catch (err) {
    redirect(`/redefinir-senha?t=${encodeURIComponent(token)}&erro=${encodeURIComponent(errorMessage(err))}`);
  }
  redirect((role === 'admin' ? '/login/hub/entrar' : '/login') + '?ok=' + encodeURIComponent('Senha nova criada. Entre com ela.'));
}
