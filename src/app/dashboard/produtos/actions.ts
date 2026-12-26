'use server';

import { redirect } from 'next/navigation';
import { requirePermission } from '@/lib/auth';
import { errorMessage } from '@/lib/util';
import { createProduct, markShipped, setProductActive, updateProduct, type ProductInput } from '@/lib/domain/products';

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
