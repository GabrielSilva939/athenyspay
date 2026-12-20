import { notFound } from 'next/navigation';
import { cache } from 'react';
import { requireMerchant } from '@/lib/auth';
import { getProduct } from '@/lib/domain/products';
import { getProductSettings } from '@/lib/domain/product-shell';

/** Produto da loja ativa, com as configurações. Cacheado por requisição (layout e página usam). */
export const loadProduct = cache(async (id: string) => {
  const ctx = await requireMerchant();
  const product = await getProduct(ctx.merchant.id, id);
  if (!product) notFound();
  const settings = await getProductSettings(product.id, product.kind);
  return { ...ctx, product, settings, base: `/dashboard/produtos/${product.id}` };
});
