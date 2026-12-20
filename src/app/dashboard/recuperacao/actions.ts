'use server';

import { redirect } from 'next/navigation';
import { requirePermission, requireMerchant } from '@/lib/auth';
import { errorMessage } from '@/lib/util';
import { assertApproved } from '@/lib/domain/users';
import { recoverExpiredPayment } from '@/lib/domain/recovery';

const str = (fd: FormData, key: string) => String(fd.get(key) ?? '').trim();

export async function recoverPaymentAction(fd: FormData) {
  const path = '/dashboard/recuperacao';
  let newId = '';
  try {
    const { merchant, user } = await requirePermission('payments.create');
    assertApproved(merchant);
    const created = await recoverExpiredPayment(merchant, str(fd, 'id'), user.id);
    newId = created.id;
  } catch (err) {
    redirect(`${path}?erro=${encodeURIComponent(errorMessage(err))}`);
  }
  redirect(`${path}?ok=${encodeURIComponent('Nova cobrança Pix gerada. Envie o link ao comprador.')}&novo=${encodeURIComponent(newId)}`);
}
