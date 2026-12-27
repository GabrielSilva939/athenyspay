import { db } from '../db';
import { safeUrl } from '../checkout-layout';
import { AppError, newId, nowIso } from '../util';

const MAX_IMAGE_BYTES = 450_000;
const MAX_PER_LINK = 30;
const DAY_MS = 86_400_000;

/** Lê um data URL de imagem (JPEG, PNG ou WebP), já reduzido no navegador. */
export function parseImage(dataUrl: string): { mime: string; data: string } {
  const m = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw new AppError('Imagem inválida. Use JPG, PNG ou WebP.', 400, 'invalid_image');
  if (Math.floor((m[2].length * 3) / 4) > MAX_IMAGE_BYTES) throw new AppError('Imagem grande demais (máximo 450 KB depois de reduzida).', 400, 'invalid_image');
  return { mime: m[1], data: m[2] };
}

/** Endereço de imagem aceito no checkout: https ou uma imagem enviada para a própria plataforma. */
export function cleanImageUrl(raw: string, label: string): string | null {
  if (!raw.trim()) return null;
  const url = safeUrl(raw);
  if (!url) throw new AppError(`${label}: use um endereço de imagem começando com https://`, 400, 'invalid_checkout');
  return url;
}

/** Guarda uma imagem do checkout e devolve o endereço público. Ela só aparece quando o checkout for salvo com esse endereço. */
export async function saveCheckoutImage(merchantId: string, linkId: string, dataUrl: string): Promise<string> {
  const img = parseImage(dataUrl);
  const link = await db().first<{ n: number }>(
    'SELECT (SELECT COUNT(*) FROM checkout_images WHERE link_id = l.id) AS n FROM payment_links l WHERE l.id = ? AND l.merchant_id = ?',
    [linkId, merchantId],
  );
  if (!link) throw new AppError('Link não encontrado.', 404, 'not_found');
  if (link.n >= MAX_PER_LINK && link.n - (await removeUnusedImages(linkId)) >= MAX_PER_LINK) {
    throw new AppError('Este checkout já tem muitas imagens. Tire as que não usa, salve e tente de novo amanhã.', 400, 'too_many_images');
  }
  const id = newId('img');
  await db().run('INSERT INTO checkout_images (id, link_id, mime, data, created_at) VALUES (?, ?, ?, ?, ?)', [id, linkId, img.mime, img.data, nowIso()]);
  return `/api/public/checkout-imagem/${id}`;
}

/** Apaga imagens que o checkout não usa há mais de um dia (o prazo protege uma edição ainda não salva). */
async function removeUnusedImages(linkId: string): Promise<number> {
  const r = await db().run(
    `DELETE FROM checkout_images WHERE link_id = ? AND created_at < ?
       AND NOT EXISTS (SELECT 1 FROM link_photos f WHERE f.link_id = checkout_images.link_id AND instr(f.url, checkout_images.id))
       AND NOT EXISTS (SELECT 1 FROM checkout_extras e WHERE e.link_id = checkout_images.link_id AND instr(e.banner_url, checkout_images.id))
       AND NOT EXISTS (SELECT 1 FROM checkout_layouts c WHERE c.link_id = checkout_images.link_id AND instr(c.layout, checkout_images.id))
       AND NOT EXISTS (SELECT 1 FROM bump_photos b JOIN order_bumps o ON o.id = b.bump_id WHERE o.link_id = checkout_images.link_id AND o.active = 1 AND instr(b.url, checkout_images.id))`,
    [linkId, new Date(Date.now() - DAY_MS).toISOString()],
  );
  return r.changes;
}

export async function getCheckoutImage(id: string): Promise<{ mime: string; data: string } | undefined> {
  return db().first<{ mime: string; data: string }>('SELECT mime, data FROM checkout_images WHERE id = ?', [id]);
}

/** Define ou tira a foto do link. Quem chama já conferiu que o link é da loja. */
export async function setLinkPhoto(linkId: string, url: string | null): Promise<void> {
  if (!url) {
    await db().run('DELETE FROM link_photos WHERE link_id = ?', [linkId]);
    return;
  }
  await db().run(
    `INSERT INTO link_photos (link_id, url, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(link_id) DO UPDATE SET url = excluded.url, updated_at = excluded.updated_at`,
    [linkId, url, nowIso()],
  );
}
