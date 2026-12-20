import { appUrl } from '@/lib/util';
import type { ProductRow } from '@/lib/domain/products';

export function presentProduct(p: ProductRow) {
  return {
    id: p.id,
    object: 'product',
    name: p.name,
    description: p.description,
    kind: p.kind,
    price_cents: p.price_cents,
    image_url: p.image_url ? (p.image_url.startsWith('/') ? `${appUrl()}${p.image_url}` : p.image_url) : null,
    stock: p.stock,
    active: p.active === 1,
    checkout_url: `${appUrl()}/l/${p.link_id}`,
    payment_link_id: p.link_id,
    created_at: p.created_at,
  };
}
