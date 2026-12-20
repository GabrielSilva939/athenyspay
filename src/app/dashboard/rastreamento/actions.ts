'use server';

import { redirect } from 'next/navigation';
import { requirePermission } from '@/lib/auth';
import { errorMessage } from '@/lib/util';
import { addAdSpend, removeAdSpend, saveCapiConfig } from '@/lib/domain/tracking';

const PATH = '/dashboard/rastreamento';
const str = (fd: FormData, key: string) => String(fd.get(key) ?? '').trim();
const go = (aba: string, key: 'ok' | 'erro', msg: string): never => redirect(`${PATH}?aba=${aba}&${key}=${encodeURIComponent(msg)}`);

export async function addSpendAction(fd: FormData) {
  try {
    const { merchant, user } = await requirePermission('links.manage');
    await addAdSpend(merchant.id, { day: str(fd, 'day'), source: str(fd, 'source'), campaign: str(fd, 'campaign'), amount: str(fd, 'amount') }, user.id);
  } catch (err) {
    go('gastos', 'erro', errorMessage(err));
  }
  go('gastos', 'ok', 'Gasto lançado. O lucro e o ROAS já consideram esse valor.');
}

export async function removeSpendAction(fd: FormData) {
  try {
    const { merchant, user } = await requirePermission('links.manage');
    await removeAdSpend(merchant.id, str(fd, 'id'), user.id);
  } catch (err) {
    go('gastos', 'erro', errorMessage(err));
  }
  go('gastos', 'ok', 'Lançamento removido.');
}

export async function saveCapiAction(fd: FormData) {
  try {
    const { merchant, user } = await requirePermission('settings.manage');
    await saveCapiConfig(
      merchant.id,
      { pixelId: str(fd, 'pixel_id'), accessToken: str(fd, 'access_token'), testEventCode: str(fd, 'test_event_code'), active: fd.get('active') === 'on' },
      user.id,
    );
  } catch (err) {
    go('configurar', 'erro', errorMessage(err));
  }
  go('configurar', 'ok', 'Pixel salvo. Cada venda paga será enviada para a Meta pelo servidor.');
}
