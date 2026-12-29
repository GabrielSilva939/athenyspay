import { runAfterResponse } from '../background';
import { webUrl } from '../checkout-api';
import { db } from '../db';
import { ASK_ALL, type Ask } from '../handoff';
import type { MerchantRow } from '../types';
import { AppError, newId, nowIso } from '../util';
import { audit } from './audit';
import { parseImage } from './images';
import { assertSafeWebhookUrl } from './webhooks';

/** Lojas conectadas: um vendedor pode ter várias. O dinheiro cai na mesma conta; marca, checkout e chaves são de cada uma. */

export type StoreMode = 'checkout' | 'pix';
export type Store = {
  id: string;
  merchantId: string;
  name: string;
  /** Vazio: usa a cor e o logo da conta. */
  color: string | null;
  logo: string | null;
  mode: StoreMode;
  ask: Ask;
  returnUrl: string | null;
  postbackUrl: string | null;
  lastOrderAt: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
  createdAt: string;
};
type StoreRow = {
  id: string; merchant_id: string; name: string; color: string | null; logo_url: string | null; mode: StoreMode;
  ask_customer: number; ask_document: number; ask_address: number; return_url: string | null; postback_url: string | null;
  last_order_at: string | null; last_error: string | null; last_error_at: string | null; archived_at: string | null; created_at: string;
};

export const MAX_STORES = 50;

const toStore = (r: StoreRow): Store => ({
  id: r.id, merchantId: r.merchant_id, name: r.name, color: r.color, logo: r.logo_url, mode: r.mode,
  ask: { customer: !!r.ask_customer, document: !!r.ask_document, address: !!r.ask_address },
  returnUrl: r.return_url, postbackUrl: r.postback_url,
  lastOrderAt: r.last_order_at, lastError: r.last_error, lastErrorAt: r.last_error_at, createdAt: r.created_at,
});

export async function getStore(merchantId: string, id: string): Promise<Store | null> {
  const r = await db().first<StoreRow>('SELECT * FROM checkout_stores WHERE id = ? AND merchant_id = ? AND archived_at IS NULL', [id, merchantId]);
  return r ? toStore(r) : null;
}

type BrandRow = { name: string; color: string | null; logo_url: string | null };

/** Vale também para a loja desconectada: os pedidos abertos continuam com a cara dela. */
export async function loadStoreBrand(merchantId: string, storeId: string | null | undefined): Promise<BrandRow | null> {
  if (!storeId) return null;
  return (await db().first<BrandRow>('SELECT name, color, logo_url FROM checkout_stores WHERE id = ? AND merchant_id = ?', [storeId, merchantId])) ?? null;
}

/** Marca do checkout: a da loja e, no que ela não definiu, a da conta. */
export function brandOf(merchant: MerchantRow | null | undefined, store: BrandRow | null): { name: string; logo: string | null; color: string | null } {
  const own = merchant?.brand_color && merchant.brand_color !== '#ff7a00' ? merchant.brand_color : null;
  // O logo da conta traz o nome da conta: loja com outro nome e sem logo mostra o próprio nome.
  const same = !store || store.name === merchant?.brand_name;
  return { name: store?.name ?? merchant?.brand_name ?? 'Loja', logo: store?.logo_url ?? (same ? merchant?.brand_logo_url ?? null : null), color: store?.color ?? own };
}

export async function storeOfPayment(paymentId: string): Promise<{ id: string; name: string } | null> {
  return (await db().first<{ id: string; name: string }>('SELECT s.id, s.name FROM checkout_store_payments sp JOIN checkout_stores s ON s.id = sp.store_id WHERE sp.payment_id = ?', [paymentId])) ?? null;
}

/**
 * Loja de um pedido da API: a da chave, a indicada em "store" ou, na chave da conta inteira, a primeira criada.
 * Uma loja nova nunca muda para onde vão os pedidos de um site que já funcionava.
 */
export async function resolveStore(merchantId: string, keyStore: string | null, asked: unknown): Promise<Store | null> {
  const wanted = typeof asked === 'string' ? asked.trim() : '';
  if (keyStore && wanted && wanted !== keyStore) throw new AppError('Esta chave é de outra loja. Tire "store" ou use a chave da loja certa.', 400, 'store_mismatch');
  const id = keyStore ?? wanted;
  if (id) {
    const s = await getStore(merchantId, id);
    if (!s) throw new AppError(keyStore ? 'A loja desta chave foi desconectada.' : 'Loja não encontrada em "store".', 400, 'store_not_found');
    return s;
  }
  const r = await db().first<StoreRow>('SELECT * FROM checkout_stores WHERE merchant_id = ? AND archived_at IS NULL ORDER BY created_at, id LIMIT 1', [merchantId]);
  return r ? toStore(r) : null;
}

export async function markStoreOrder(id: string): Promise<void> {
  await runAfterResponse(() => db().run('UPDATE checkout_stores SET last_order_at = ?, last_error = NULL, last_error_at = NULL WHERE id = ?', [nowIso(), id]));
}

/** Pedido recusado aparece no painel da loja, com o motivo. */
export async function markStoreError(id: string, message: string): Promise<void> {
  await runAfterResponse(() => db().run('UPDATE checkout_stores SET last_error = ?, last_error_at = ? WHERE id = ?', [message.slice(0, 300), nowIso(), id]));
}

export type StoreSummary = Store & { keys: number; paidCount: number; paidCents: number };

export async function listStores(merchantId: string): Promise<StoreSummary[]> {
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const rows = await db().all<StoreRow & { keys: number; paid_count: number; paid_cents: number }>(
    `SELECT s.*,
       (SELECT COUNT(*) FROM checkout_store_keys sk JOIN api_keys k ON k.id = sk.key_id WHERE sk.store_id = s.id AND k.revoked_at IS NULL) AS keys,
       COALESCE(t.n, 0) AS paid_count, COALESCE(t.total, 0) AS paid_cents
     FROM checkout_stores s
     LEFT JOIN (SELECT sp.store_id, COUNT(*) AS n, SUM(p.amount_cents) AS total FROM payments p JOIN checkout_store_payments sp ON sp.payment_id = p.id
                 WHERE p.merchant_id = ? AND p.status = 'paid' AND p.created_at >= ? GROUP BY sp.store_id) t ON t.store_id = s.id
     WHERE s.merchant_id = ? AND s.archived_at IS NULL ORDER BY s.created_at, s.id`,
    [merchantId, since, merchantId],
  );
  return rows.map((r) => ({ ...toStore(r), keys: r.keys, paidCount: r.paid_count, paidCents: r.paid_cents }));
}

function cleanName(raw: string): string {
  const name = raw.replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > 60) throw new AppError('Dê um nome de 2 a 60 letras para a loja.');
  return name;
}

export async function createStore(merchantId: string, rawName: string, actorId: string): Promise<Store> {
  const name = cleanName(rawName);
  const n = await db().first<{ n: number }>('SELECT COUNT(*) AS n FROM checkout_stores WHERE merchant_id = ? AND archived_at IS NULL', [merchantId]);
  if ((n?.n ?? 0) >= MAX_STORES) throw new AppError(`Sua conta já tem ${MAX_STORES} lojas. Desconecte uma que não usa mais.`);
  const now = nowIso();
  const id = newId('loja');
  const r = await db().first<StoreRow>(
    `INSERT INTO checkout_stores (id, merchant_id, name, ask_customer, ask_document, ask_address, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
    [id, merchantId, name, Number(ASK_ALL.customer), Number(ASK_ALL.document), Number(ASK_ALL.address), now, now],
  );
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'store.created', target: id, details: { name } });
  return toStore(r!);
}

/** `logo`: imagem nova (data URL), `null` para tirar ou `undefined` para manter. */
export type StoreInput = { name: string; color: string | null; logo?: string | null; mode: StoreMode; ask: Ask; returnUrl: string; postbackUrl: string };

export async function saveStore(merchantId: string, id: string, input: StoreInput, actorId: string): Promise<Store> {
  const store = await getStore(merchantId, id);
  if (!store) throw new AppError('Loja não encontrada.', 404, 'not_found');
  const name = cleanName(input.name);
  if (input.color && !/^#[0-9a-fA-F]{6}$/.test(input.color)) throw new AppError('Use uma cor no formato #RRGGBB.');
  if (input.mode !== 'checkout' && input.mode !== 'pix') throw new AppError('Escolha como o comprador paga.');
  const returnUrl = webUrl(input.returnUrl, 'Endereço para voltar à loja');
  const postbackUrl = input.postbackUrl.trim() ? assertSafeWebhookUrl(input.postbackUrl.trim()) : null;
  let logo = store.logo;
  if (input.logo === null) logo = null;
  if (input.logo) {
    const img = parseImage(input.logo);
    const logoId = newId('logo');
    await db().run('INSERT INTO checkout_store_logos (id, store_id, mime, data, created_at) VALUES (?, ?, ?, ?, ?)', [logoId, id, img.mime, img.data, nowIso()]);
    logo = `/api/public/logo/${logoId}`;
  }
  await db().run(
    `UPDATE checkout_stores SET name = ?, color = ?, logo_url = ?, mode = ?, ask_customer = ?, ask_document = ?, ask_address = ?, return_url = ?, postback_url = ?, updated_at = ?
     WHERE id = ? AND merchant_id = ?`,
    [name, input.color, logo, input.mode, Number(input.ask.customer), Number(input.ask.document), Number(input.ask.address), returnUrl, postbackUrl, nowIso(), id, merchantId],
  );
  if (logo !== store.logo) await db().run('DELETE FROM checkout_store_logos WHERE store_id = ? AND id <> ?', [id, logo?.split('/').pop() ?? '']);
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'store.updated', target: id, details: { mode: input.mode, ...input.ask } });
  return { ...store, name, color: input.color, logo, mode: input.mode, ask: input.ask, returnUrl, postbackUrl };
}

/** Desconectar desliga as chaves da loja na hora. As vendas dela continuam no histórico. */
export async function archiveStore(merchantId: string, id: string, actorId: string): Promise<void> {
  const now = nowIso();
  const r = await db().run('UPDATE checkout_stores SET archived_at = ? WHERE id = ? AND merchant_id = ? AND archived_at IS NULL', [now, id, merchantId]);
  if (r.changes === 0) throw new AppError('Loja não encontrada.', 404, 'not_found');
  await db().run('UPDATE api_keys SET revoked_at = ? WHERE merchant_id = ? AND revoked_at IS NULL AND id IN (SELECT key_id FROM checkout_store_keys WHERE store_id = ?)', [now, merchantId, id]);
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'store.archived', target: id });
}

export type StoreKey = { id: string; prefix: string; createdAt: string; lastUsedAt: string | null };

export async function listStoreKeys(merchantId: string, id: string): Promise<StoreKey[]> {
  const rows = await db().all<{ id: string; prefix: string; created_at: string; last_used_at: string | null }>(
    `SELECT k.id, k.prefix, k.created_at, k.last_used_at FROM checkout_store_keys sk JOIN api_keys k ON k.id = sk.key_id
     WHERE sk.store_id = ? AND k.merchant_id = ? AND k.revoked_at IS NULL ORDER BY k.created_at DESC`,
    [id, merchantId],
  );
  return rows.map((r) => ({ id: r.id, prefix: r.prefix, createdAt: r.created_at, lastUsedAt: r.last_used_at }));
}
