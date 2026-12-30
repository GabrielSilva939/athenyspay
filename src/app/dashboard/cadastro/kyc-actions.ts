'use server';

import QRCode from 'qrcode';
import { requirePermission } from '@/lib/auth';
import { createKycLink } from '@/lib/domain/kyc-link';
import { errorMessage } from '@/lib/util';

export type PhoneLink = { svg: string; url: string; expiresAt: string } | { erro: string };

/** QR Code para tirar as fotos dos documentos pelo celular. */
export async function phoneLinkAction(): Promise<PhoneLink> {
  try {
    const { merchant, user } = await requirePermission('settings.manage');
    const { url, expiresAt } = await createKycLink(merchant, user.id);
    return { url, expiresAt, svg: await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }) };
  } catch (err) {
    return { erro: errorMessage(err) };
  }
}
