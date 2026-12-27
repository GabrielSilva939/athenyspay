'use server';

import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth';
import { addPhoto, orderPhotos, removePhoto, saveOptions, type PhotoRow } from '@/lib/domain/physical';
import { errorMessage } from '@/lib/util';

export type PhotosResult = { ok: true; photos: PhotoRow[] } | { ok: false; error: string };

async function photos(productId: string, task: (merchantId: string, userId: string) => Promise<PhotoRow[]>): Promise<PhotosResult> {
  try {
    const { merchant, user } = await requirePermission('links.manage');
    const list = await task(merchant.id, user.id);
    revalidatePath(`/dashboard/produtos/${productId}`, 'layout');
    return { ok: true, photos: list };
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}

export async function addPhotoAction(productId: string, dataUrl: string): Promise<PhotosResult> {
  return photos(productId, (m, u) => addPhoto(m, productId, dataUrl, u));
}
export async function removePhotoAction(productId: string, photoId: string): Promise<PhotosResult> {
  return photos(productId, (m, u) => removePhoto(m, productId, photoId, u));
}
export async function orderPhotosAction(productId: string, ids: string[]): Promise<PhotosResult> {
  return photos(productId, (m, u) => orderPhotos(m, productId, ids.map(String), u));
}

export async function saveOptionsAction(productId: string, options: unknown, stock: Record<string, string>): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const { merchant, user } = await requirePermission('links.manage');
    await saveOptions(merchant.id, productId, options, stock, user.id);
    revalidatePath(`/dashboard/produtos/${productId}/variacoes`);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}
