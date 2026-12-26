'use server';

import { redirect } from 'next/navigation';
import { requirePermission } from '@/lib/auth';
import { errorMessage } from '@/lib/util';
import { appById } from '@/lib/apps-catalog';
import { createApp, removeApp } from '@/lib/domain/apps';
import { resendDelivery, sendTestEvent } from '@/lib/domain/webhooks';

const str = (fd: FormData, key: string) => String(fd.get(key) ?? '').trim();
const back = (app: string, key: 'ok' | 'erro', msg: string): never => {
  const a = appById(app) ? `app=${app}&` : '';
  redirect(`/dashboard/integracoes?${a}${key}=${encodeURIComponent(msg)}`);
};

export async function createAppAction(fd: FormData) {
  const app = str(fd, 'app');
  try {
    const { merchant, user } = await requirePermission('webhooks.manage');
    const fields: Record<string, string> = {};
    for (const [k, v] of fd.entries()) if (k.startsWith('f_')) fields[k.slice(2)] = String(v);
    await createApp(
      merchant.id,
      { app, name: str(fd, 'name'), url: str(fd, 'url'), events: fd.getAll('events').map(String), productIds: fd.getAll('products').map(String), fields },
      user.id,
    );
  } catch (err) {
    back(app, 'erro', errorMessage(err));
  }
  back(app, 'ok', 'Integração salva. Use "Testar" para enviar uma venda de exemplo.');
}

export async function removeAppAction(fd: FormData) {
  const app = str(fd, 'app');
  try {
    const { merchant, user } = await requirePermission('webhooks.manage');
    await removeApp(merchant.id, str(fd, 'id'), user.id);
  } catch (err) {
    back(app, 'erro', errorMessage(err));
  }
  back(app, 'ok', 'Integração removida.');
}

export async function testAppAction(fd: FormData) {
  const app = str(fd, 'app');
  let delivered = false;
  try {
    const { merchant } = await requirePermission('webhooks.manage');
    delivered = await sendTestEvent(merchant.id, str(fd, 'id'), str(fd, 'event'));
  } catch (err) {
    back(app, 'erro', errorMessage(err));
  }
  if (delivered) back(app, 'ok', 'Venda de exemplo entregue: o app respondeu com sucesso.');
  back(app, 'erro', 'Venda de exemplo enviada, mas o app recusou. Veja o motivo em Últimos envios, logo abaixo.');
}

export async function resendAppAction(fd: FormData) {
  const app = str(fd, 'app');
  let delivered = false;
  try {
    const { merchant } = await requirePermission('webhooks.manage');
    delivered = await resendDelivery(merchant.id, str(fd, 'id'));
  } catch (err) {
    back(app, 'erro', errorMessage(err));
  }
  if (delivered) back(app, 'ok', 'Envio refeito: o app respondeu com sucesso.');
  back(app, 'erro', 'Envio refeito, mas o app recusou de novo. Veja o motivo em Últimos envios.');
}
