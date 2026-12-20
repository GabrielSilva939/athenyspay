'use server';

import { redirect } from 'next/navigation';
import { requirePermission, requireMerchant } from '@/lib/auth';
import { errorMessage } from '@/lib/util';
import { assertApproved } from '@/lib/domain/users';
import { saveNotificationSettings } from '@/lib/domain/notifications';

export async function saveNotificationsAction(fd: FormData) {
  const path = '/dashboard/notificacoes';
  try {
    const { merchant } = await requirePermission('settings.manage');
    assertApproved(merchant);
    await saveNotificationSettings(merchant.id, fd.get('email_paid') === 'on', fd.get('email_expired') === 'on');
  } catch (err) {
    redirect(`${path}?erro=${encodeURIComponent(errorMessage(err))}`);
  }
  redirect(`${path}?ok=${encodeURIComponent('Preferências salvas.')}`);
}
