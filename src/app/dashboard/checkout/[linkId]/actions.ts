'use server';

import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth';
import { cleanCheckoutInput, cleanExtrasInput, saveCheckoutExtras, saveCheckoutSettings, type CheckoutInput, type ExtrasInput } from '@/lib/domain/checkout';
import { createOrderBump, removeOrderBump } from '@/lib/domain/growth';
import { cleanImageUrl, saveCheckoutImage } from '@/lib/domain/images';
import { cleanPerks, savePerks, type PerksInput } from '@/lib/domain/perks';
import { assertApproved } from '@/lib/domain/users';
import { errorMessage } from '@/lib/util';

export type EditorResult = { ok: true } | { ok: false; error: string };

async function run(linkId: string, task: (merchantId: string, userId: string) => Promise<unknown>): Promise<EditorResult> {
  try {
    const { merchant, user } = await requirePermission('links.manage');
    assertApproved(merchant);
    await task(merchant.id, user.id);
    revalidatePath(`/dashboard/checkout/${linkId}`);
    revalidatePath(`/l/${linkId}`);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}

/** Salva textos, aparência, contador, garantia, depoimentos e campos do comprador. */
export async function saveCheckoutAction(linkId: string, settings: CheckoutInput, extras: ExtrasInput, perks: PerksInput | null): Promise<EditorResult> {
  return run(linkId, async (merchantId, userId) => {
    // Valida tudo antes de gravar, para nunca salvar só metade.
    cleanCheckoutInput(settings);
    cleanExtrasInput(extras);
    if (perks) cleanPerks(perks);
    await Promise.all([
      saveCheckoutSettings(merchantId, linkId, settings, userId),
      saveCheckoutExtras(merchantId, linkId, extras, userId),
      perks ? savePerks(merchantId, linkId, perks) : null,
    ]);
  });
}

export async function addBumpAction(linkId: string, title: string, description: string, amount: string, photo: string): Promise<EditorResult> {
  return run(linkId, (merchantId, userId) => createOrderBump(merchantId, linkId, title, description, amount, userId, cleanImageUrl(photo, 'Foto')));
}

export async function removeBumpAction(linkId: string, bumpId: string): Promise<EditorResult> {
  return run(linkId, (merchantId, userId) => removeOrderBump(merchantId, bumpId, userId));
}

/** Envia uma imagem do editor ou do construtor. O checkout só muda quando a pessoa clicar em Salvar. */
export async function uploadImageAction(linkId: string, dataUrl: string): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  try {
    const { merchant } = await requirePermission('links.manage');
    assertApproved(merchant);
    return { ok: true, url: await saveCheckoutImage(merchant.id, linkId, dataUrl) };
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}
