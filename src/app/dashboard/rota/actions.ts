'use server';

import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth';
import { choosePixRoute } from '@/lib/domain/pix-route';
import { errorMessage } from '@/lib/util';

export async function choosePixRouteAction(route: string): Promise<{ error: string | null }> {
  try {
    const { merchant, user } = await requirePermission('settings.manage');
    await choosePixRoute(merchant.id, String(route), user.id);
  } catch (err) {
    return { error: errorMessage(err) };
  }
  revalidatePath('/dashboard/rota');
  return { error: null };
}
