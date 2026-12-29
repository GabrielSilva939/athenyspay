'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createApiKey, requirePermission, revokeApiKey } from '@/lib/auth';
import { createSampleCheckout } from '@/lib/domain/checkout-api';
import { archiveStore, createStore, getStore, listStoreKeys, saveStore, type StoreMode } from '@/lib/domain/stores';
import { errorMessage } from '@/lib/util';

const LIST = '/dashboard/checkout-api';
const str = (fd: FormData, k: string) => String(fd.get(k) ?? '');

export async function createStoreAction(name: string): Promise<{ error: string }> {
  let id: string;
  try {
    const { merchant, user } = await requirePermission('webhooks.manage');
    id = (await createStore(merchant.id, String(name), user.id)).id;
  } catch (err) {
    return { error: errorMessage(err) };
  }
  redirect(`${LIST}/${id}`);
}

export async function saveStoreAction(id: string, fd: FormData): Promise<{ error: string | null }> {
  try {
    const { merchant, user } = await requirePermission('webhooks.manage');
    const asks = (k: string) => fd.get(k) !== 'store';
    await saveStore(merchant.id, id, {
      name: str(fd, 'name'),
      color: str(fd, 'color') || null,
      logo: str(fd, 'imageData') || (fd.get('removeImage') ? null : undefined),
      mode: str(fd, 'mode') as StoreMode,
      ask: { customer: asks('customer'), document: asks('document'), address: asks('address') },
      returnUrl: str(fd, 'returnUrl'),
      postbackUrl: str(fd, 'postbackUrl'),
    }, user.id);
  } catch (err) {
    return { error: errorMessage(err) };
  }
  revalidatePath(LIST, 'layout');
  return { error: null };
}

/** Chave só com o que o checkout usa e só para esta loja. Aparece uma vez, na resposta deste clique. */
export async function createStoreKeyAction(id: string): Promise<{ key: string } | { error: string }> {
  try {
    const { merchant, user } = await requirePermission('api_keys.manage');
    const store = await getStore(merchant.id, id);
    if (!store) return { error: 'Loja não encontrada.' };
    const key = await createApiKey(merchant.id, `Loja ${store.name}`, user.id, ['payments:read', 'payments:write'], store.id);
    revalidatePath(LIST, 'layout');
    return { key };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

export async function revokeStoreKeyAction(id: string, keyId: string): Promise<{ error: string | null }> {
  try {
    const { merchant, user } = await requirePermission('api_keys.manage');
    if (!(await listStoreKeys(merchant.id, id)).some((k) => k.id === keyId)) return { error: 'Chave não encontrada.' };
    await revokeApiKey(merchant.id, keyId, user.id);
  } catch (err) {
    return { error: errorMessage(err) };
  }
  revalidatePath(LIST, 'layout');
  return { error: null };
}

export async function sampleCheckoutAction(id: string): Promise<{ url: string } | { error: string }> {
  try {
    const { merchant } = await requirePermission('webhooks.manage');
    const store = await getStore(merchant.id, id);
    if (!store) return { error: 'Loja não encontrada.' };
    return { url: `/c/${(await createSampleCheckout(store)).id}` };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

export async function archiveStoreAction(fd: FormData): Promise<void> {
  const { merchant, user } = await requirePermission('webhooks.manage');
  await archiveStore(merchant.id, str(fd, 'id'), user.id);
  revalidatePath(LIST, 'layout');
  redirect(LIST);
}
