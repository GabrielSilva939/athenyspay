'use server';

import { redirect } from 'next/navigation';
import { ADMIN_COOKIE, createSession, destroySession } from '@/lib/auth';
import { loginUser, registerMerchant } from '@/lib/domain/users';
import { errorMessage } from '@/lib/util';
import { db } from '@/lib/db';

const str = (fd: FormData, key: string) => String(fd.get(key) ?? '');

export async function loginAction(formData: FormData) {
  let userId: string;
  let role: string;
  try {
    const user = await loginUser(str(formData, 'email'), str(formData, 'password'));
    userId = user.id;
    role = user.role;
  } catch (err) {
    redirect(`/login?erro=${encodeURIComponent(errorMessage(err))}`);
  }
  // Contas administrativas só entram pelo painel próprio.
  if (role === 'admin') redirect('/login?erro=' + encodeURIComponent('Esta conta usa o acesso administrativo.'));
  await createSession(userId);
  redirect('/dashboard');
}

export async function loginAdminAction(formData: FormData) {
  let userId: string;
  try {
    const user = await loginUser(str(formData, 'email'), str(formData, 'password'));
    if (user.role !== 'admin') throw new Error('Acesso restrito à equipe Athenys Pay.');
    const access = await db().first<{ restricted: number }>('SELECT restricted FROM admin_access WHERE user_id = ?', [user.id]);
    if (access?.restricted) throw new Error('Esta conta está restrita. Fale com o administrador principal.');
    userId = user.id;
  } catch (err) {
    redirect(`/admin/entrar?erro=${encodeURIComponent(errorMessage(err))}`);
  }
  await createSession(userId, ADMIN_COOKIE);
  redirect('/admin');
}

export async function logoutAdminAction() {
  await destroySession(ADMIN_COOKIE);
  redirect('/admin/entrar');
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
  redirect((role === 'admin' ? '/admin/entrar' : '/login') + '?ok=' + encodeURIComponent('Senha nova criada. Entre com ela.'));
}
