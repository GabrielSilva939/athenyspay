'use server';

import { redirect } from 'next/navigation';
import { requirePermission } from '@/lib/auth';
import { errorMessage } from '@/lib/util';
import { createOrderWebhook, sendTestEvent } from '@/lib/domain/webhooks';

const PATH = '/dashboard/webhooks';
const str = (fd: FormData, key: string) => String(fd.get(key) ?? '').trim();
const go = (key: 'ok' | 'erro', msg: string): never => redirect(`${PATH}?${key}=${encodeURIComponent(msg)}`);

export async function createOrderWebhookAction(fd: FormData) {
  try {
    const { merchant, user } = await requirePermission('webhooks.manage');
    await createOrderWebhook(
      merchant.id,
      {
        name: str(fd, 'name'),
        url: str(fd, 'url'),
        events: fd.getAll('events').map(String),
        productIds: fd.getAll('products').map(String),
        mode: str(fd, 'mode'),
        secret: str(fd, 'secret'),
      },
      user.id,
    );
  } catch (err) {
    go('erro', errorMessage(err));
  }
  go('ok', 'Webhook criado. Use "Testar" para enviar um evento de exemplo.');
}

export async function testWebhookAction(fd: FormData) {
  let delivered = false;
  try {
    const { merchant } = await requirePermission('webhooks.manage');
    delivered = await sendTestEvent(merchant.id, str(fd, 'id'), str(fd, 'event'));
  } catch (err) {
    go('erro', errorMessage(err));
  }
  if (delivered) go('ok', 'Evento de teste entregue: sua URL respondeu com 2xx.');
  go('erro', 'Evento de teste enviado, mas sua URL não respondeu com 2xx. Veja o motivo em Atividades recentes.');
}
