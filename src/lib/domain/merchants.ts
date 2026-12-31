import { db } from '../db';
import { seal } from '../vault';
import { AppError, formatBRL, isValidDocument, newId, nowIso } from '../util';
import { audit } from './audit';
import { parseImage } from './images';
import { getBalanceCents } from './ledger';
import { notifyAdmins } from './push';
import type { MerchantRow } from '../types';

export interface ProfileInput {
  brandName: string;
  legalName: string;
  document: string;
  website?: string;
  phone?: string;
  withdrawalPixKey?: string;
}

export async function updateProfile(merchantId: string, input: ProfileInput): Promise<void> {
  const brandName = input.brandName.trim();
  const legalName = input.legalName.trim();
  const document = input.document.replace(/\D/g, '');
  const website = (input.website ?? '').trim();
  const phone = (input.phone ?? '').replace(/\D/g, '');
  const pixKey = (input.withdrawalPixKey ?? '').trim();

  if (brandName.length < 2 || brandName.length > 80) throw new AppError('Nome da marca inválido.');
  if (legalName && (legalName.length < 3 || legalName.length > 120)) throw new AppError('Razão social inválida.');
  if (document && !isValidDocument(document)) throw new AppError('CPF ou CNPJ inválido.');
  if (website && !/^https?:\/\/[^\s]+$/.test(website)) throw new AppError('O site deve começar com http:// ou https://.');
  if (phone && (phone.length < 10 || phone.length > 13)) throw new AppError('Telefone inválido.');
  if (pixKey.length > 77) throw new AppError('Chave Pix muito longa.');

  await db().run(
    `UPDATE merchants SET brand_name = ?, legal_name = ?, document = ?, website = ?, phone = ?,
       withdrawal_pix_key = ?, updated_at = ? WHERE id = ?`,
    [brandName, legalName || null, seal(document || null, 'document'), website || null, seal(phone || null, 'phone'), seal(pixKey || null, 'withdrawal_pix_key'), nowIso(), merchantId],
  );
  await audit({ merchantId, actorType: 'merchant', action: 'merchant.profile_updated' });
}

/** Cor e logo do checkout. `logo`: imagem nova (data URL), `null` para tirar ou `undefined` para manter o atual. */
export async function updateBranding(merchantId: string, color: string, logo: string | null | undefined): Promise<void> {
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw new AppError('Use uma cor no formato #RRGGBB.');
  const now = nowIso();
  if (logo === undefined) {
    await db().run('UPDATE merchants SET brand_color = ?, updated_at = ? WHERE id = ?', [color, now, merchantId]);
  } else {
    let id = '';
    if (logo) {
      const img = parseImage(logo);
      id = newId('logo');
      await db().run('INSERT INTO brand_logos (id, merchant_id, mime, data, created_at) VALUES (?, ?, ?, ?, ?)', [id, merchantId, img.mime, img.data, now]);
    }
    await db().run('UPDATE merchants SET brand_color = ?, brand_logo_url = ?, updated_at = ? WHERE id = ?', [color, id ? `/api/public/logo/${id}` : null, now, merchantId]);
    await db().run('DELETE FROM brand_logos WHERE merchant_id = ? AND id <> ?', [merchantId, id]);
  }
  await audit({ merchantId, actorType: 'merchant', action: 'merchant.branding_updated' });
}

export async function getBrandLogo(id: string): Promise<{ mime: string; data: string } | undefined> {
  return db().first<{ mime: string; data: string }>('SELECT mime, data FROM brand_logos WHERE id = ? UNION ALL SELECT mime, data FROM checkout_store_logos WHERE id = ?', [id, id]);
}

/** Envia o cadastro para análise. Exige razão social e documento. */
export async function submitForReview(merchant: MerchantRow): Promise<void> {
  if (!merchant.legal_name || !merchant.document) {
    throw new AppError('Preencha razão social e CPF/CNPJ antes de enviar para análise.');
  }
  if (!['incomplete', 'rejected'].includes(merchant.status)) {
    throw new AppError('Este cadastro já foi enviado ou está em outra etapa.', 409, 'invalid_state');
  }
  await db().run(
    `UPDATE merchants SET status = 'under_review', status_reason = NULL, updated_at = ?
     WHERE id = ? AND status IN ('incomplete', 'rejected')`,
    [nowIso(), merchant.id],
  );
  await audit({ merchantId: merchant.id, actorType: 'merchant', action: 'merchant.submitted_for_review' });
  await notifyAdmins({ title: 'Cadastro para aprovar', body: merchant.brand_name, url: `/login/hub/sellers/${merchant.id}`, tag: `cadastro:${merchant.id}` });
}

/** Fila de cadastros para aprovar, do que espera há mais tempo para o mais novo. */
export async function reviewQueue(): Promise<{ id: string; brand_name: string }[]> {
  return db().all<{ id: string; brand_name: string }>(
    `SELECT m.id, m.brand_name FROM merchants m LEFT JOIN merchant_controls c ON c.merchant_id = m.id
      WHERE m.status = 'under_review' AND c.closed_at IS NULL ORDER BY m.updated_at, m.id LIMIT 300`,
  );
}

export type ReviewAction = 'approve' | 'reject';

const TRANSITIONS: Record<ReviewAction, { from: string; to: string }> = {
  approve: { from: 'under_review', to: 'approved' },
  reject: { from: 'under_review', to: 'rejected' },
};

export async function reviewMerchant(
  merchantId: string,
  action: ReviewAction,
  adminId: string,
  reason?: string,
): Promise<void> {
  const t = TRANSITIONS[action];
  const result = await db().run(
    `UPDATE merchants SET status = ?, status_reason = ?, updated_at = ? WHERE id = ? AND status = ?`,
    [t.to, reason?.trim() || null, nowIso(), merchantId, t.from],
  );
  if (result.changes === 0) {
    throw new AppError('Este cadastro não pode receber esta ação no status atual.', 409, 'invalid_state');
  }
  await audit({
    merchantId,
    actorType: 'admin',
    actorId: adminId,
    action: `merchant.${action}`,
    target: merchantId,
    details: { reason: reason ?? null },
  });
}

/** Bloqueia as vendas da conta em qualquer etapa do cadastro e guarda onde ela estava, para voltar ao mesmo ponto. */
export async function blockMerchant(merchantId: string, adminId: string, reason: string): Promise<void> {
  const why = reason.trim();
  if (why.length < 3) throw new AppError('Escreva o motivo do bloqueio. O seller vê esse texto.');
  const m = await db().first<{ status: string }>('SELECT status FROM merchants WHERE id = ?', [merchantId]);
  if (!m) throw new AppError('Conta não encontrada.', 404, 'not_found');
  if (m.status === 'suspended') throw new AppError('Esta conta já está bloqueada.', 409, 'invalid_state');
  await setSuspended(merchantId, m.status, why.slice(0, 300));
  await audit({ merchantId, actorType: 'admin', actorId: adminId, action: 'merchant.suspend', target: merchantId, details: { reason: why } });
}

async function setSuspended(merchantId: string, from: string, reason: string): Promise<void> {
  const now = nowIso();
  await db().run(
    `INSERT INTO merchant_controls (merchant_id, previous_status, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(merchant_id) DO UPDATE SET previous_status = excluded.previous_status, updated_at = excluded.updated_at`,
    [merchantId, from, now],
  );
  const r = await db().run(`UPDATE merchants SET status = 'suspended', status_reason = ?, updated_at = ? WHERE id = ? AND status = ?`, [reason, now, merchantId, from]);
  if (!r.changes) throw new AppError('A conta mudou enquanto você olhava. Recarregue a página.', 409, 'conflict');
}

export async function unblockMerchant(merchantId: string, adminId: string): Promise<void> {
  const c = await getControls(merchantId);
  if (c?.closed_at) throw new AppError('Esta conta foi excluída. Use Restaurar conta.', 409, 'invalid_state');
  // Conta suspensa antes de existir este registro só podia ter vindo de aprovada.
  await leaveSuspended(merchantId, c?.previous_status ?? 'approved');
  await audit({ merchantId, actorType: 'admin', actorId: adminId, action: 'merchant.reactivate', target: merchantId });
}

async function leaveSuspended(merchantId: string, to: string): Promise<void> {
  const r = await db().run(`UPDATE merchants SET status = ?, status_reason = NULL, updated_at = ? WHERE id = ? AND status = 'suspended'`, [to, nowIso(), merchantId]);
  if (!r.changes) throw new AppError('Esta conta não está bloqueada.', 409, 'invalid_state');
}

export interface MerchantControls { previous_status: string | null; closed_at: string | null; closed_email: string | null }

export async function getControls(merchantId: string): Promise<MerchantControls | undefined> {
  return db().first<MerchantControls>('SELECT previous_status, closed_at, closed_email FROM merchant_controls WHERE merchant_id = ?', [merchantId]);
}

/**
 * Exclui a conta: ninguém mais entra, os checkouts param e o e-mail fica livre. As vendas e os lançamentos ficam
 * guardados, porque são o registro do dinheiro de quem comprou e vendeu. Dá para restaurar.
 * `withBalance`: exclui mesmo com saldo; o valor continua registrado como devido ao seller.
 */
export async function closeMerchant(merchantId: string, adminId: string, withBalance = false): Promise<void> {
  const m = await db().first<{ status: string; user_id: string; email: string }>('SELECT m.status, m.user_id, u.email FROM merchants m JOIN users u ON u.id = m.user_id WHERE m.id = ?', [merchantId]);
  if (!m) throw new AppError('Conta não encontrada.', 404, 'not_found');
  if ((await getControls(merchantId))?.closed_at) throw new AppError('Esta conta já foi excluída.', 409, 'invalid_state');
  const open = await db().first<{ n: number }>(`SELECT COUNT(*) AS n FROM withdrawals WHERE merchant_id = ? AND status IN ('requested', 'approved')`, [merchantId]);
  if (Number(open?.n ?? 0) > 0) throw new AppError('Há saque em aberto. Pague ou recuse o saque antes de excluir.', 409, 'open_withdrawal');
  const balance = await getBalanceCents(merchantId);
  if (balance > 0 && !withBalance) throw new AppError(`O seller ainda tem ${formatBRL(balance)} de saldo. Marque que você sabe disso para excluir.`, 409, 'has_balance');

  if (m.status !== 'suspended') await setSuspended(merchantId, m.status, 'Conta encerrada.');
  const now = nowIso();
  await db().run(
    `INSERT INTO merchant_controls (merchant_id, previous_status, closed_at, closed_email, closed_by, updated_at) VALUES (?, 'approved', ?, ?, ?, ?)
     ON CONFLICT(merchant_id) DO UPDATE SET closed_at = excluded.closed_at, closed_email = excluded.closed_email, closed_by = excluded.closed_by, updated_at = excluded.updated_at`,
    [merchantId, now, m.email, adminId, now],
  );
  // Sem o e-mail não há como entrar nem pedir senha nova; a pessoa pode criar outra conta com ele.
  await db().run('UPDATE users SET email = ? WHERE id = ?', [`excluida:${m.user_id}`, m.user_id]);
  await db().run('UPDATE api_keys SET revoked_at = ? WHERE merchant_id = ? AND revoked_at IS NULL', [now, merchantId]);
  await db().run('DELETE FROM merchant_members WHERE merchant_id = ?', [merchantId]);
  for (const table of ['sessions', 'push_subscriptions', 'password_resets']) await db().run(`DELETE FROM ${table} WHERE user_id = ?`, [m.user_id]);
  await audit({ merchantId, actorType: 'admin', actorId: adminId, action: 'merchant.closed', target: merchantId, details: { email: m.email, ...(balance > 0 && { amountCents: balance }) } });
}

/** Desfaz a exclusão. Chaves de API e equipe não voltam: o dono cria de novo. */
export async function reopenMerchant(merchantId: string, adminId: string): Promise<void> {
  const c = await getControls(merchantId);
  if (!c?.closed_at || !c.closed_email) throw new AppError('Esta conta não está excluída.', 409, 'invalid_state');
  if (await db().first('SELECT id FROM users WHERE email = ?', [c.closed_email])) throw new AppError('O e-mail desta conta já é usado por outra. Não dá para restaurar.', 409, 'email_taken');
  await db().run('UPDATE users SET email = ? WHERE id = (SELECT user_id FROM merchants WHERE id = ?)', [c.closed_email, merchantId]);
  await leaveSuspended(merchantId, c.previous_status ?? 'incomplete');
  await db().run('UPDATE merchant_controls SET closed_at = NULL, closed_email = NULL, closed_by = NULL, updated_at = ? WHERE merchant_id = ?', [nowIso(), merchantId]);
  await audit({ merchantId, actorType: 'admin', actorId: adminId, action: 'merchant.reopened', target: merchantId });
}

/** Taxa do Pix da conta. Vale para as próximas cobranças; substitui também uma taxa própria do método, que teria prioridade. */
export async function updateMerchantFees(
  merchantId: string,
  feeBps: number,
  fixedFeeCents: number,
  adminId: string,
): Promise<void> {
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > 2000) throw new AppError('A taxa percentual vai de 0 a 20%.');
  if (!Number.isInteger(fixedFeeCents) || fixedFeeCents < 0 || fixedFeeCents > 10000) {
    throw new AppError('A taxa fixa vai de R$ 0,00 a R$ 100,00.');
  }
  await db().run('UPDATE merchants SET fee_bps = ?, fixed_fee_cents = ?, updated_at = ? WHERE id = ?', [
    feeBps,
    fixedFeeCents,
    nowIso(),
    merchantId,
  ]);
  await db().run(`DELETE FROM merchant_method_terms WHERE merchant_id = ? AND method = 'pix'`, [merchantId]);
  await audit({
    merchantId,
    actorType: 'admin',
    actorId: adminId,
    action: 'merchant.fees_updated',
    target: merchantId,
    details: { feeBps, fixedFeeCents },
  });
}
