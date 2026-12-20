'use server';

import { redirect } from 'next/navigation';
import { requirePermission, requireMerchant } from '@/lib/auth';
import { errorMessage } from '@/lib/util';
import { assertApproved } from '@/lib/domain/users';
import { createCoupon, setCouponActive, createOrderBump, removeOrderBump, setPixel, type PixelProvider } from '@/lib/domain/growth';
import { saveCheckoutSettings } from '@/lib/domain/checkout';

const str = (fd: FormData, key: string) => String(fd.get(key) ?? '').trim();

function back(path: string, ok?: string): never {
  redirect(`${path}${ok ? `?ok=${encodeURIComponent(ok)}` : ''}`);
}
function fail(path: string, err: unknown): never {
  redirect(`${path}?erro=${encodeURIComponent(errorMessage(err))}`);
}

export async function createCouponAction(fd: FormData) {
  const path = '/dashboard/cupons';
  try {
    const { merchant, user } = await requirePermission('coupons.manage');
    assertApproved(merchant);
    await createCoupon(
      merchant.id,
      {
        code: str(fd, 'code'),
        kind: str(fd, 'kind') === 'amount' ? 'amount' : 'percent',
        value: str(fd, 'value'),
        maxUses: str(fd, 'maxUses') || null,
        expiresAt: str(fd, 'expiresAt') || null,
      },
      user.id,
    );
  } catch (err) {
    fail(path, err);
  }
  back(path, 'Cupom criado.');
}

export async function toggleCouponAction(fd: FormData) {
  const path = '/dashboard/cupons';
  try {
    const { merchant, user } = await requirePermission('coupons.manage');
    await setCouponActive(merchant.id, str(fd, 'id'), str(fd, 'active') === '1', user.id);
  } catch (err) {
    fail(path, err);
  }
  back(path, 'Cupom atualizado.');
}

export async function createBumpAction(fd: FormData) {
  const linkId = str(fd, 'linkId');
  const path = '/dashboard/links';
  try {
    const { merchant, user } = await requirePermission('links.manage');
    assertApproved(merchant);
    await createOrderBump(merchant.id, linkId, str(fd, 'title'), str(fd, 'description'), str(fd, 'amount'), user.id);
  } catch (err) {
    fail(path, err);
  }
  back(path, 'Oferta adicionada ao link.');
}

export async function removeBumpAction(fd: FormData) {
  const path = '/dashboard/links';
  try {
    const { merchant, user } = await requirePermission('links.manage');
    await removeOrderBump(merchant.id, str(fd, 'id'), user.id);
  } catch (err) {
    fail(path, err);
  }
  back(path, 'Oferta removida.');
}

export async function savePixelsAction(fd: FormData) {
  const path = '/dashboard/configuracoes';
  try {
    const { merchant, user } = await requirePermission('settings.manage');
    const providers: PixelProvider[] = ['meta', 'google', 'tiktok'];
    for (const p of providers) {
      await setPixel(merchant.id, p, str(fd, `pixel_${p}`), user.id);
    }
  } catch (err) {
    fail(path, err);
  }
  back(path, 'Pixels salvos.');
}

export async function saveCheckoutAction(fd: FormData) {
  const path = '/dashboard/links';
  try {
    const { merchant, user } = await requirePermission('links.manage');
    assertApproved(merchant);
    await saveCheckoutSettings(
      merchant.id,
      str(fd, 'linkId'),
      {
        headline: str(fd, 'headline'),
        message: str(fd, 'message'),
        accentColor: str(fd, 'accentColor'),
        successMessage: str(fd, 'successMessage'),
      },
      user.id,
    );
  } catch (err) {
    fail(path, err);
  }
  back(path, 'Checkout do link atualizado.');
}
