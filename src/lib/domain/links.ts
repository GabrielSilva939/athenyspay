import { db } from '../db';
import { AppError, assertAmountCents, newId, nowIso } from '../util';
import { audit } from './audit';
import type { MerchantRow, PaymentLinkRow } from '../types';
import { assertApproved } from './users';

export async function createPaymentLink(merchantId: string, name: string, description: string, amountCents: number, actorId: string) {
  const cleanName = name.trim();
  if (cleanName.length < 2 || cleanName.length > 100) throw new AppError('Nome do link inválido (2 a 100 caracteres).');
  const merchant = await db().first<MerchantRow>('SELECT * FROM merchants WHERE id = ?', [merchantId]);
  if (!merchant) throw new AppError('Loja não encontrada.', 404, 'not_found');
  assertApproved(merchant); // sem aprovação não há link de pagamento
  assertAmountCents(amountCents);
  const id = newId('lnk');
  await db().run(
    'INSERT INTO payment_links (id, merchant_id, name, description, amount_cents, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)',
    [id, merchantId, cleanName, description.trim().slice(0, 300) || null, amountCents, nowIso()],
  );
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'payment_link.created', target: id });
  return id;
}

export async function listPaymentLinks(merchantId: string): Promise<PaymentLinkRow[]> {
  return db().all<PaymentLinkRow>('SELECT * FROM payment_links WHERE merchant_id = ? ORDER BY created_at DESC', [merchantId]);
}

export type LinkSummary = PaymentLinkRow & {
  /** Cobranças de qualquer status. Link com cobrança não pode ser excluído. */
  payment_count: number;
  paid_count: number;
  bump_count: number;
  /** Produto dono do link (link principal ou oferta). Nulo nos links avulsos. */
  product_id: string | null;
  /** Foto do link ou, sem ela, a imagem do produto. */
  image_url: string | null;
};

/** Links da loja com vendas, ofertas e produto em uma consulta só (em produção cada consulta é uma chamada HTTP). */
export async function listLinkSummaries(merchantId: string): Promise<LinkSummary[]> {
  return db().all<LinkSummary>(
    `SELECT l.*, COALESCE(s.total, 0) AS payment_count, COALESCE(s.paid, 0) AS paid_count,
            COALESCE(b.n, 0) AS bump_count, COALESCE(p.id, o.product_id) AS product_id,
            COALESCE(f.url, p.image_url, op.image_url) AS image_url
       FROM payment_links l
       LEFT JOIN (SELECT payment_link_id, COUNT(*) AS total, SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS paid
                    FROM payments WHERE merchant_id = ? GROUP BY payment_link_id) s ON s.payment_link_id = l.id
       LEFT JOIN (SELECT link_id, COUNT(*) AS n FROM order_bumps WHERE active = 1 GROUP BY link_id) b ON b.link_id = l.id
       LEFT JOIN products p ON p.link_id = l.id
       LEFT JOIN product_offers o ON o.link_id = l.id
       LEFT JOIN products op ON op.id = o.product_id
       LEFT JOIN link_photos f ON f.link_id = l.id
      WHERE l.merchant_id = ?
      ORDER BY l.created_at DESC`,
    [merchantId, merchantId],
  );
}

/** Links ativos iguais (mesmo nome e preço) que nunca geraram cobrança. O que já vendeu, ou o mais recente, fica de fora. */
export function repeatedLinks(links: LinkSummary[]): LinkSummary[] {
  const groups = new Map<string, LinkSummary[]>();
  for (const l of links) {
    if (!l.active || l.product_id) continue;
    const key = `${l.name.trim().toLowerCase()}|${l.amount_cents}`;
    groups.set(key, [...(groups.get(key) ?? []), l]);
  }
  return [...groups.values()].flatMap((group) => {
    const unused = group.filter((l) => l.payment_count === 0);
    return unused.length === group.length ? unused.slice(1) : unused;
  });
}

/** Desativa os links repetidos. Dá para ativar de novo um por um. */
export async function deactivateRepeatedLinks(merchantId: string, actorId: string): Promise<number> {
  const ids = repeatedLinks(await listLinkSummaries(merchantId)).map((l) => l.id);
  if (!ids.length) return 0;
  await db().run('UPDATE payment_links SET active = 0 WHERE merchant_id = ? AND id IN (SELECT value FROM json_each(?))', [merchantId, JSON.stringify(ids)]);
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'payment_link.repeated_deactivated', details: { ids } });
  return ids.length;
}

/** Exclui um link avulso que nunca gerou cobrança. Os outros só podem ser desativados, para não perder o histórico. */
export async function deletePaymentLink(merchantId: string, id: string, actorId: string): Promise<void> {
  const link = (await listLinkSummaries(merchantId)).find((l) => l.id === id);
  if (!link) throw new AppError('Link não encontrado.', 404, 'not_found');
  if (link.product_id) throw new AppError('Este link é de um produto. Altere pela aba Produtos.', 409, 'link_in_use');
  if (link.payment_count > 0) throw new AppError('Este link já gerou cobranças. Desative em vez de excluir, para manter o histórico.', 409, 'link_in_use');
  await db().run('DELETE FROM bump_photos WHERE bump_id IN (SELECT id FROM order_bumps WHERE link_id = ?)', [id]);
  const tables = ['order_bumps', 'checkout_settings', 'checkout_extras', 'checkout_perks', 'checkout_layouts', 'checkout_images', 'link_photos', 'tracking_visits'];
  await Promise.all(tables.map((table) => db().run(`DELETE FROM ${table} WHERE link_id = ?`, [id])));
  // A chave estrangeira barra a exclusão se uma cobrança entrou neste meio-tempo.
  await db().run('DELETE FROM payment_links WHERE id = ? AND merchant_id = ?', [id, merchantId]);
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'payment_link.deleted', target: id, details: { name: link.name } });
}

export async function getActivePaymentLink(id: string): Promise<PaymentLinkRow | undefined> {
  return db().first<PaymentLinkRow>('SELECT * FROM payment_links WHERE id = ? AND active = 1', [id]);
}

export async function setPaymentLinkActive(merchantId: string, id: string, active: boolean, actorId: string) {
  const result = await db().run('UPDATE payment_links SET active = ? WHERE id = ? AND merchant_id = ?', [
    active ? 1 : 0,
    id,
    merchantId,
  ]);
  if (result.changes === 0) throw new AppError('Link não encontrado.', 404, 'not_found');
  await audit({ merchantId, actorType: 'merchant', actorId, action: active ? 'payment_link.activated' : 'payment_link.deactivated', target: id });
}
