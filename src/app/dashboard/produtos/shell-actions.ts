'use server';

import { redirect } from 'next/navigation';
import { requirePermission } from '@/lib/auth';
import { db } from '@/lib/db';
import { AppError, errorMessage, isValidEmail, parseBRL } from '@/lib/util';
import { cleanShippingSetup, saveShippingSetup } from '@/lib/domain/physical';
import { createProduct, setProductActive } from '@/lib/domain/products';
import {
  CATEGORIES,
  cleanHttpsUrl,
  cleanWhatsapp,
  createOffer,
  removeProductImage,
  saveProductImage,
  saveProductSettings,
  setOfferActive,
  updateProductCore,
  type Delivery,
} from '@/lib/domain/product-shell';
import { saveCheckoutImage } from '@/lib/domain/images';
import { createOrderBump, removeOrderBump } from '@/lib/domain/growth';
import { assertApproved } from '@/lib/domain/users';

const str = (fd: FormData, key: string) => String(fd.get(key) ?? '').trim();
const on = (fd: FormData, key: string) => fd.get(key) === 'on';

/** Volta para a página do produto de onde veio o formulário (nunca para fora do painel). */
function backPath(fd: FormData, fallback: string): string {
  const b = str(fd, 'back');
  return b.startsWith('/dashboard/produtos/') && !b.includes('//') ? b : fallback;
}
function go(path: string, key: 'ok' | 'erro', msg: string): never {
  redirect(`${path.split('?')[0]}?${key}=${encodeURIComponent(msg)}`);
}

function intOrNull(raw: string, label: string, max: number): number | null {
  if (!raw) return null;
  if (!/^\d+$/.test(raw) || Number(raw) > max) throw new AppError(`${label} inválido.`, 400, 'invalid_product');
  return Number(raw);
}
function cleanCategory(raw: string): string | null {
  return (CATEGORIES as readonly string[]).includes(raw) ? raw : null;
}
function cleanGuarantee(raw: string): number {
  const n = Number(raw || 7);
  if (![0, 7, 14, 21, 30].includes(n)) throw new AppError('Garantia inválida.', 400, 'invalid_product');
  return n;
}
function cleanDelivery(raw: string): Delivery {
  return raw === 'members' || raw === 'external' || raw === 'physical' ? raw : 'email';
}
function cleanSupportEmail(raw: string): string | null {
  if (!raw) return null;
  const e = raw.toLowerCase();
  if (!isValidEmail(e)) throw new AppError('E-mail de suporte inválido.', 400, 'invalid_product');
  return e;
}

/* ----------------------------- Adicionar produto (3 passos) ----------------------------- */

export async function createProductWizardAction(fd: FormData) {
  let productId = '';
  try {
    const { merchant, user } = await requirePermission('links.manage');
    const delivery = cleanDelivery(str(fd, 'delivery'));
    const description = str(fd, 'description').slice(0, 100);
    const product = await createProduct(
      merchant.id,
      {
        kind: delivery === 'physical' ? 'physical' : 'digital',
        name: str(fd, 'name'),
        description,
        price: str(fd, 'price'),
        accessUrl: delivery === 'physical' || delivery === 'members' ? '' : str(fd, 'accessUrl'),
        shipping: str(fd, 'shipping'),
        stock: str(fd, 'stock'),
      },
      user.id,
    );
    productId = product.id;
    await saveProductSettings(
      merchant.id,
      product.id,
      {
        internal_name: str(fd, 'internalName').slice(0, 100) || null,
        category: cleanCategory(str(fd, 'category')),
        guarantee_days: cleanGuarantee(str(fd, 'guaranteeDays')),
        delivery,
        request_address: delivery === 'physical',
        support_email: cleanSupportEmail(str(fd, 'supportEmail')),
      },
      user.id,
    );
    const image = str(fd, 'imageData');
    if (image) await saveProductImage(merchant.id, product.id, image, user.id);
  } catch (err) {
    // Se o produto chegou a ser criado, segue para a página dele com o aviso do que faltou.
    if (productId) go(`/dashboard/produtos/${productId}`, 'erro', errorMessage(err));
    go('/dashboard/produtos/novo', 'erro', errorMessage(err));
  }
  if (str(fd, 'delivery') === 'physical') go(`/dashboard/produtos/${productId}/produto`, 'ok', 'Produto criado e checkout no ar. Agora coloque as outras fotos e, se tiver, as variações.');
  if (str(fd, 'delivery') === 'members') go(`/dashboard/produtos/${productId}/membros`, 'ok', 'Produto criado e checkout no ar. Agora é só montar as aulas.');
  go(`/dashboard/produtos/${productId}`, 'ok', 'Produto criado. O checkout já está no ar.');
}

/* ----------------------------- Configuração ----------------------------- */

export async function saveProductInfoAction(fd: FormData) {
  const id = str(fd, 'productId');
  const path = backPath(fd, `/dashboard/produtos/${id}/produto`);
  try {
    const { merchant, user } = await requirePermission('links.manage');
    await updateProductCore(merchant.id, id, { name: str(fd, 'name'), description: str(fd, 'description').slice(0, 100) || null }, user.id);
    await saveProductSettings(
      merchant.id,
      id,
      {
        internal_name: str(fd, 'internalName').slice(0, 100) || null,
        category: cleanCategory(str(fd, 'category')),
        guarantee_days: cleanGuarantee(str(fd, 'guaranteeDays')),
        video_url: cleanHttpsUrl(str(fd, 'videoUrl'), 'Vídeo'),
      },
      user.id,
    );
    if (on(fd, 'removeImage')) await removeProductImage(merchant.id, id, user.id);
    const image = str(fd, 'imageData');
    if (image) await saveProductImage(merchant.id, id, image, user.id);
  } catch (err) {
    go(path, 'erro', errorMessage(err));
  }
  go(path, 'ok', 'Produto salvo.');
}

export async function savePaymentAction(fd: FormData) {
  const id = str(fd, 'productId');
  const path = backPath(fd, `/dashboard/produtos/${id}/pagamento`);
  try {
    const { merchant, user } = await requirePermission('links.manage');
    await updateProductCore(merchant.id, id, { price_cents: parseBRL(str(fd, 'price')) }, user.id);
  } catch (err) {
    go(path, 'erro', errorMessage(err));
  }
  go(path, 'ok', 'Pagamento salvo.');
}

export async function saveDeliveryAction(fd: FormData) {
  const id = str(fd, 'productId');
  const path = backPath(fd, `/dashboard/produtos/${id}/entrega`);
  try {
    const { merchant, user } = await requirePermission('links.manage');
    const delivery = cleanDelivery(str(fd, 'delivery'));
    const physical = delivery === 'physical';
    const col = (name: string) => fd.getAll(name).map(String);
    const setup = physical
      ? cleanShippingSetup(col('freteNome').map((name, i) => ({ name, price: col('freteValor')[i], minDays: col('freteMin')[i], maxDays: col('freteMax')[i] })), str(fd, 'freteGratis'), { city: str(fd, 'origemCidade'), uf: str(fd, 'origemUf') })
      : null;
    await updateProductCore(
      merchant.id,
      id,
      physical
        ? {
            kind: 'physical',
            access_url: null,
            access_note: null,
            stock: intOrNull(str(fd, 'stock'), 'Estoque', 1_000_000),
            sku: str(fd, 'sku').slice(0, 40) || null,
            weight_grams: intOrNull(str(fd, 'weight'), 'Peso', 100_000),
          }
        : {
            kind: 'digital',
            // Na área da Athenys o link antigo fica guardado: ele volta se o canal mudar de novo.
            ...(delivery === 'members'
              ? {}
              : { access_url: cleanHttpsUrl(str(fd, 'accessUrl'), 'Link de acesso'), access_note: str(fd, 'accessNote').slice(0, 400) || null }),
            shipping_cents: 0,
            stock: null,
          },
      user.id,
    );
    if (setup) await saveShippingSetup(merchant.id, id, setup, user.id);
    await saveProductSettings(
      merchant.id,
      id,
      {
        delivery,
        confirm_email: on(fd, 'confirmEmail'),
        coupon_field: on(fd, 'couponField'),
        request_address: physical || on(fd, 'requestAddress'),
        support_email: cleanSupportEmail(str(fd, 'supportEmail')),
        support_whatsapp: cleanWhatsapp(str(fd, 'supportWhatsapp')),
        producer_name: str(fd, 'producerName').slice(0, 60) || null,
        sales_page_url: cleanHttpsUrl(str(fd, 'salesPageUrl'), 'Página de vendas'),
      },
      user.id,
    );
  } catch (err) {
    go(path, 'erro', errorMessage(err));
  }
  if (str(fd, 'delivery') === 'members' && str(fd, 'was') !== 'members') go(`/dashboard/produtos/${id}/membros`, 'ok', 'Área de membros ativada. Agora é só montar as aulas.');
  go(path, 'ok', 'Entrega salva.');
}

export async function toggleProductStatusAction(fd: FormData) {
  const id = str(fd, 'productId');
  const path = backPath(fd, `/dashboard/produtos/${id}`);
  try {
    const { merchant, user } = await requirePermission('links.manage');
    await setProductActive(merchant.id, id, str(fd, 'active') !== '1', user.id);
  } catch (err) {
    go(path, 'erro', errorMessage(err));
  }
  go(path, 'ok', str(fd, 'active') === '1' ? 'Produto pausado: o checkout saiu do ar.' : 'Produto ativo: o checkout está no ar.');
}

/* ----------------------------- Ferramentas ----------------------------- */

export async function createOfferAction(fd: FormData) {
  const id = str(fd, 'productId');
  const path = backPath(fd, `/dashboard/produtos/${id}/ofertas`);
  try {
    const { merchant, user } = await requirePermission('links.manage');
    assertApproved(merchant);
    await createOffer(merchant.id, id, str(fd, 'name'), str(fd, 'price'), user.id);
  } catch (err) {
    go(path, 'erro', errorMessage(err));
  }
  go(path, 'ok', 'Oferta criada com link próprio.');
}

export async function toggleOfferAction(fd: FormData) {
  const id = str(fd, 'productId');
  const path = backPath(fd, `/dashboard/produtos/${id}/ofertas`);
  try {
    const { merchant, user } = await requirePermission('links.manage');
    await setOfferActive(merchant.id, id, str(fd, 'linkId'), str(fd, 'active') !== '1', user.id);
  } catch (err) {
    go(path, 'erro', errorMessage(err));
  }
  go(path, 'ok', 'Oferta atualizada.');
}

export async function addBumpAction(fd: FormData) {
  const id = str(fd, 'productId');
  const path = backPath(fd, `/dashboard/produtos/${id}/order-bump`);
  try {
    const { merchant, user } = await requirePermission('links.manage');
    assertApproved(merchant);
    const image = str(fd, 'imageData');
    const photo = image ? await saveCheckoutImage(merchant.id, str(fd, 'linkId'), image) : null;
    await createOrderBump(merchant.id, str(fd, 'linkId'), str(fd, 'title'), str(fd, 'description'), str(fd, 'amount'), user.id, photo);
  } catch (err) {
    go(path, 'erro', errorMessage(err));
  }
  go(path, 'ok', 'Order bump adicionado.');
}

export async function removeBumpAction(fd: FormData) {
  const id = str(fd, 'productId');
  const path = backPath(fd, `/dashboard/produtos/${id}/order-bump`);
  try {
    const { merchant, user } = await requirePermission('links.manage');
    await removeOrderBump(merchant.id, str(fd, 'bumpId'), user.id);
  } catch (err) {
    go(path, 'erro', errorMessage(err));
  }
  go(path, 'ok', 'Order bump removido.');
}

export async function saveUpsellAction(fd: FormData) {
  const id = str(fd, 'productId');
  const path = backPath(fd, `/dashboard/produtos/${id}/upsell`);
  try {
    const { merchant, user } = await requirePermission('links.manage');
    const linkId = str(fd, 'upsellLinkId') || null;
    if (linkId) {
      const owned = await db().first('SELECT id FROM payment_links WHERE id = ? AND merchant_id = ?', [linkId, merchant.id]);
      if (!owned) throw new AppError('Oferta de upsell não encontrada.', 404, 'not_found');
    }
    await saveProductSettings(
      merchant.id,
      id,
      {
        upsell_link_id: linkId,
        upsell_title: str(fd, 'upsellTitle').slice(0, 120) || null,
        thankyou_url: cleanHttpsUrl(str(fd, 'thankyouUrl'), 'Página de obrigado'),
      },
      user.id,
    );
  } catch (err) {
    go(path, 'erro', errorMessage(err));
  }
  go(path, 'ok', 'Upsell salvo.');
}

export async function saveExitPopupAction(fd: FormData) {
  const id = str(fd, 'productId');
  const path = backPath(fd, `/dashboard/produtos/${id}/exit-popup`);
  try {
    const { merchant, user } = await requirePermission('links.manage');
    const code = str(fd, 'exitCoupon').toUpperCase() || null;
    const enabled = on(fd, 'exitEnabled');
    if (enabled && !code) throw new AppError('Escolha o cupom que a promoção vai oferecer.', 400, 'invalid_product');
    if (code) {
      const c = await db().first('SELECT id FROM coupons WHERE merchant_id = ? AND code = ? AND active = 1', [merchant.id, code]);
      if (!c) throw new AppError('Cupom não encontrado ou inativo. Crie o cupom em Cupons primeiro.', 400, 'invalid_product');
    }
    await saveProductSettings(merchant.id, id, { exit_enabled: enabled, exit_title: str(fd, 'exitTitle').slice(0, 120) || null, exit_coupon: code }, user.id);
  } catch (err) {
    go(path, 'erro', errorMessage(err));
  }
  go(path, 'ok', 'Promoção de saída salva.');
}
