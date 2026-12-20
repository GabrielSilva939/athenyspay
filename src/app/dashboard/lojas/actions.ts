'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { ACTIVE_MERCHANT_COOKIE, getCurrentUser } from '@/lib/auth';
import { listMerchantAccess } from '@/lib/domain/team';

/** Troca a loja ativa do painel. Só aceita lojas às quais o usuário já tem acesso. */
export async function switchMerchantAction(fd: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const id = String(fd.get('merchant_id') ?? '');
  const access = await listMerchantAccess(user.id);
  if (access.some((m) => m.merchant.id === id)) {
    const jar = await cookies();
    jar.set(ACTIVE_MERCHANT_COOKIE, id, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 60 * 24 * 365,
    });
  }
  redirect('/dashboard');
}
