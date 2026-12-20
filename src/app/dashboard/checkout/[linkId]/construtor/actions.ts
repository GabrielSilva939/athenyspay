'use server';

import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth';
import { saveCheckoutLayout } from '@/lib/domain/checkout';
import { errorMessage } from '@/lib/util';

/** Salva o layout do construtor (JSON validado e limpo no servidor). */
export async function saveLayoutAction(linkId: string, json: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const { merchant, user } = await requirePermission('links.manage');
    let raw: unknown;
    try {
      raw = JSON.parse(json);
    } catch {
      return { ok: false, error: 'Layout inválido.' };
    }
    await saveCheckoutLayout(merchant.id, linkId, raw, user.id);
    revalidatePath(`/l/${linkId}`);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}
