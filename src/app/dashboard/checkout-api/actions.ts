'use server';

import { revalidatePath } from 'next/cache';
import { createApiKey, requirePermission } from '@/lib/auth';
import { saveCheckoutApiSettings } from '@/lib/domain/checkout-api';
import type { Ask } from '@/lib/handoff';
import { errorMessage } from '@/lib/util';

export async function saveCheckoutApiAction(ask: Ask, returnUrl: string): Promise<{ error: string | null }> {
  try {
    const { merchant, user } = await requirePermission('webhooks.manage');
    await saveCheckoutApiSettings(merchant.id, { ask: { customer: ask.customer === true, document: ask.document === true, address: ask.address === true }, returnUrl: String(returnUrl) }, user.id);
  } catch (err) {
    return { error: errorMessage(err) };
  }
  revalidatePath('/dashboard/checkout-api');
  return { error: null };
}

/** Chave só com o que o checkout usa. Aparece uma vez, na resposta deste clique, e não fica guardada em lugar nenhum. */
export async function createCheckoutKeyAction(): Promise<{ key: string } | { error: string }> {
  try {
    const { merchant, user } = await requirePermission('api_keys.manage');
    return { key: await createApiKey(merchant.id, 'Checkout na sua loja', user.id, ['payments:read', 'payments:write']) };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}
