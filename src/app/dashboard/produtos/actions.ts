'use server';

import { redirect } from 'next/navigation';
import { requirePermission } from '@/lib/auth';
import { errorMessage } from '@/lib/util';
import { createProduct, markShipped, setProductActive, updateProduct, type ProductInput } from '@/lib/domain/products';
import { saveCheckoutExtras, saveCheckoutSettings } from '@/lib/domain/checkout';
import { createOrderBump, removeOrderBump } from '@/lib/domain/growth';
import { assertApproved } from '@/lib/domain/users';

const str = (fd: FormData, key: string) => String(fd.get(key) ?? '').trim();
function go(path: string, key: 'ok' | 'erro', msg: string): never {
  redirect(`${path}${path.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(msg)}`);
}

function productInput(fd: FormData): ProductInput {
  return {
    kind: str(fd, 'kind'),
    name: str(fd, 'name'),
    description: str(fd, 'description'),
    price: str(fd, 'price'),
    imageUrl: str(fd, 'imageUrl'),
    accessUrl: str(fd, 'accessUrl'),
    accessNote: str(fd, 'accessNote'),
    sku: str(fd, 'sku'),
    stock: str(fd, 'stock'),
    shipping: str(fd, 'shipping'),
    weight: str(fd, 'weight'),
  };
}

export async function createProductAction(fd: FormData) {
  const path = '/dashboard/produtos';
  let linkId = '';
  try {
    const { merchant, user } = await requirePermission('links.manage');
    const p = await createProduct(merchant.id, productInput(fd), user.id);
    linkId = p.link_id;
  } catch (err) {
    go(path, 'erro', errorMessage(err));
  }
  go(`/dashboard/checkout/${linkId}`, 'ok', 'Produto criado. Personalize o checkout dele abaixo.');
}

export async function updateProductAction(fd: FormData) {
  const path = '/dashboard/produtos';
  try {
    const { merchant, user } = await requirePermission('links.manage');
    await updateProduct(merchant.id, str(fd, 'id'), productInput(fd), user.id);
  } catch (err) {
    go(path, 'erro', errorMessage(err));
  }
  go(path, 'ok', 'Produto atualizado.');
}

export async function toggleProductAction(fd: FormData) {
  const path = '/dashboard/produtos';
  try {
    const { merchant, user } = await requirePermission('links.manage');
    await setProductActive(merchant.id, str(fd, 'id'), str(fd, 'active') !== '1', user.id);
  } catch (err) {
    go(path, 'erro', errorMessage(err));
  }
  go(path, 'ok', 'Produto atualizado.');
}

export async function markShippedAction(fd: FormData) {
  const path = '/dashboard/produtos/pedidos';
  try {
    const { merchant, user } = await requirePermission('links.manage');
    await markShipped(merchant.id, str(fd, 'paymentId'), str(fd, 'tracking'), user.id);
  } catch (err) {
    go(path, 'erro', errorMessage(err));
  }
  go(path, 'ok', 'Pedido marcado como enviado.');
}

/* ----------------------------- Editor de checkout ----------------------------- */

export async function saveCheckoutEditorAction(fd: FormData) {
  const linkId = str(fd, 'linkId');
  const path = `/dashboard/checkout/${linkId}`;
  try {
    const { merchant, user } = await requirePermission('links.manage');
    assertApproved(merchant);
    await saveCheckoutSettings(
      merchant.id,
      linkId,
      { headline: str(fd, 'headline'), message: str(fd, 'message'), accentColor: str(fd, 'accentColor'), successMessage: str(fd, 'successMessage') },
      user.id,
    );
    await saveCheckoutExtras(
      merchant.id,
      linkId,
      {
        bannerUrl: str(fd, 'bannerUrl'),
        timerMinutes: str(fd, 'timerMinutes'),
        timerText: str(fd, 'timerText'),
        guaranteeDays: str(fd, 'guaranteeDays'),
        testimonials: [0, 1, 2].map((i) => ({ name: str(fd, `t${i}_name`), text: str(fd, `t${i}_text`) })),
        showSalesCount: fd.get('showSalesCount') === 'on',
        requirePhone: fd.get('requirePhone') === 'on',
        requireDocument: fd.get('requireDocument') === 'on',
      },
      user.id,
    );
  } catch (err) {
    go(path, 'erro', errorMessage(err));
  }
  go(path, 'ok', 'Checkout salvo.');
}

export async function addBumpEditorAction(fd: FormData) {
  const linkId = str(fd, 'linkId');
  const path = `/dashboard/checkout/${linkId}`;
  try {
    const { merchant, user } = await requirePermission('links.manage');
    assertApproved(merchant);
    await createOrderBump(merchant.id, linkId, str(fd, 'title'), str(fd, 'description'), str(fd, 'amount'), user.id);
  } catch (err) {
    go(path, 'erro', errorMessage(err));
  }
  go(path, 'ok', 'Oferta adicionada.');
}

export async function removeBumpEditorAction(fd: FormData) {
  const linkId = str(fd, 'linkId');
  const path = `/dashboard/checkout/${linkId}`;
  try {
    const { merchant, user } = await requirePermission('links.manage');
    await removeOrderBump(merchant.id, str(fd, 'id'), user.id);
  } catch (err) {
    go(path, 'erro', errorMessage(err));
  }
  go(path, 'ok', 'Oferta removida.');
}
