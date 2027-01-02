'use server';

import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth';
import { endAbTest, startAbTest } from '@/lib/domain/pix-ab';
import { savePixOrder } from '@/lib/domain/pix-route';
import { errorMessage } from '@/lib/util';

type Result = { error: string | null };

async function change(run: (merchantId: string, userId: string) => Promise<void>): Promise<Result> {
  try {
    const { merchant, user } = await requirePermission('settings.manage');
    await run(merchant.id, user.id);
  } catch (err) {
    return { error: errorMessage(err) };
  }
  revalidatePath('/dashboard/adquirentes');
  return { error: null };
}

export async function saveOrderAction(ids: string[], auto: boolean): Promise<Result> {
  return change((m, u) => savePixOrder(m, ids.slice(0, 20).map(String), u, auto === true));
}

export async function startAbAction(ids: string[]): Promise<Result> {
  return change((m, u) => startAbTest(m, ids.slice(0, 3).map(String), u));
}

export async function endAbAction(keep: string | null): Promise<Result> {
  return change((m, u) => endAbTest(m, keep === null ? null : String(keep), u));
}
