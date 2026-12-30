'use server';

import { redirect } from 'next/navigation';
import { requireMerchant } from '@/lib/auth';
import { merchantReply, openTicket } from '@/lib/domain/support-tickets';
import { errorMessage } from '@/lib/util';

const str = (fd: FormData, key: string) => String(fd.get(key) ?? '').trim();
const PAGE = '/dashboard/suporte';

export async function openTicketAction(fd: FormData) {
  let id: string;
  try {
    const { merchant, user } = await requireMerchant();
    id = await openTicket(merchant, user.id, str(fd, 'topic'), str(fd, 'body'));
  } catch (err) {
    redirect(`${PAGE}?assunto=${encodeURIComponent(str(fd, 'topic'))}&erro=${encodeURIComponent(errorMessage(err))}`);
  }
  redirect(`${PAGE}?conversa=${id}`);
}

export async function replyAction(fd: FormData) {
  const id = str(fd, 'id');
  try {
    const { merchant, user } = await requireMerchant();
    await merchantReply(merchant, user.id, id, str(fd, 'body'));
  } catch (err) {
    redirect(`${PAGE}?conversa=${encodeURIComponent(id)}&erro=${encodeURIComponent(errorMessage(err))}`);
  }
  redirect(`${PAGE}?conversa=${encodeURIComponent(id)}`);
}
