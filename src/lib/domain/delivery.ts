import { db } from '../db';
import { renderEmail } from '../email-template';
import { AppError, appUrl, formatBRL, formatDateTime, isValidEmail, nowIso } from '../util';
import { audit } from './audit';
import { getArea } from './area';
import { accessLinkMark, listPaymentEmails, queueEmail, sendQueued, type OutboxRow } from './notifications';
import { getProductSettings } from './product-shell';
import { getProductByLink, type ProductRow } from './products';
import { buyersWithoutAccess, enroll, enrollmentForPayment, getEnrollment, revokeForPayment, upsertStudent, type Student } from './students';
import type { MerchantRow, PaymentRow } from '../types';

/**
 * Entrega do produto digital: a Athenys manda o acesso direto para o e-mail do comprador assim que o Pix é pago.
 * Vale para o link do produtor e para a área de membros Athenys.
 */

const MAX_RESENDS_PER_HOUR = 5;
/** Compradores antigos liberados por clique, e quantos ao mesmo tempo. */
const PAST_BUYERS_BATCH = 24;
const PARALLEL = 8;

type Access = { student: Student | null; url: string };

/** Acesso que este produto entrega, ou null quando não há o que entregar por e-mail. */
async function accessFor(product: ProductRow, student: () => Promise<Student>): Promise<Access | null> {
  if (product.kind !== 'digital') return null;
  if ((await getArea(product.id))?.active) {
    const s = await student();
    return { student: s, url: accessLinkMark(s.id, product.id) };
  }
  return product.access_url ? { student: null, url: product.access_url } : null;
}

async function queueAccessEmail(merchant: MerchantRow, product: ProductRow, access: Access, to: string, name: string, p: PaymentRow | null): Promise<string> {
  const settings = await getProductSettings(product.id, product.kind);
  const first = name.trim().split(' ')[0];
  const support = settings.support_email
    ? `Precisa de ajuda? Fale com ${merchant.brand_name}: ${settings.support_email}${settings.support_whatsapp ? ` ou WhatsApp +${settings.support_whatsapp}` : ''}.`
    : '';
  const content = renderEmail({
    brand: merchant.brand_name || 'ATHENYS',
    title: 'Seu acesso está liberado',
    paragraphs: [
      p ? `Olá, ${first}. Seu pagamento foi confirmado e você já pode acessar ${product.name}.` : `Olá, ${first}. ${merchant.brand_name} liberou para você o acesso a ${product.name}.`,
      ...(!access.student && product.access_note ? [product.access_note] : []),
    ],
    button: { label: access.student ? 'Entrar na área de membros' : 'Acessar agora', url: access.url },
    facts: p
      ? [
          ['Produto', p.description || product.name],
          ['Valor pago', formatBRL(p.amount_cents)],
          ['Data', formatDateTime(p.paid_at)],
          ['Pedido', `#${p.id.replace(/^pay_/, '').slice(0, 8).toUpperCase()}`],
        ]
      : [],
    notes: [
      ...(access.student ? [`Este botão entra direto uma vez, por até 7 dias. Depois, abra ${appUrl()}/aluno e entre com o e-mail ${to}.`] : [`Se o botão não abrir, copie este endereço no navegador: ${access.url}`]),
      support,
      'Pagamento e entrega processados pela Athenys Pay.',
    ].filter(Boolean),
  });
  return queueEmail({ merchantId: merchant.id, paymentId: p?.id ?? null, kind: p ? 'access_granted' : 'access_invite', to, subject: `Seu acesso: ${product.name}`, ...content });
}

/**
 * Entrega de uma venda paga: cria a matrícula (quando é área de membros) e manda o e-mail de acesso.
 * Não depende das preferências de notificação da loja: entregar o que foi comprado é obrigação.
 * Devolve false quando o produto não tem acesso para entregar.
 */
export async function deliverPurchase(merchant: MerchantRow, p: PaymentRow): Promise<boolean> {
  try {
    if (!p.payment_link_id || !p.customer_email) return false;
    const product = await getProductByLink(p.payment_link_id);
    if (!product) return false;
    const access = await accessFor(product, async () => {
      const student = await upsertStudent(p.customer_email!, p.customer_name);
      await enroll(product, student, p.id);
      return student;
    });
    if (!access) return false;
    await sendQueued(await queueAccessEmail(merchant, product, access, p.customer_email, p.customer_name, p));
    return true;
  } catch (err) {
    console.error('[entrega] falha ao entregar o acesso', p.id, err instanceof Error ? err.message : err);
    return false;
  }
}

/* ----------------------------- Cobrança no painel ----------------------------- */

export type DeliveryState = { product: ProductRow | undefined; canResend: boolean; members: boolean; emails: OutboxRow[] };

export async function deliveryState(merchantId: string, p: PaymentRow): Promise<DeliveryState> {
  const [product, emails] = await Promise.all([
    p.payment_link_id ? getProductByLink(p.payment_link_id) : undefined,
    listPaymentEmails(merchantId, p.id),
  ]);
  const members = product?.kind === 'digital' ? Boolean((await getArea(product.id))?.active) : false;
  return { product, members, emails, canResend: p.status === 'paid' && product?.kind === 'digital' && (members || !!product.access_url) };
}

/** Manda o acesso de novo. Se o comprador errou o e-mail, o novo endereço passa a valer na cobrança e na matrícula. */
export async function resendAccess(merchant: MerchantRow, p: PaymentRow, rawEmail: string, actorId: string): Promise<{ to: string; sent: boolean }> {
  const to = rawEmail.trim().toLowerCase();
  if (!isValidEmail(to)) throw new AppError('Informe um e-mail válido.', 400, 'invalid_email');
  if (p.status !== 'paid') throw new AppError('Só dá para reenviar o acesso de uma venda paga.', 409, 'invalid_state');
  const product = p.payment_link_id ? await getProductByLink(p.payment_link_id) : undefined;
  if (!product) throw new AppError('Esta cobrança não é de um produto com entrega digital.', 400, 'no_delivery');
  const recent = await db().first<{ n: number }>(
    "SELECT COUNT(*) AS n FROM email_outbox WHERE payment_id = ? AND kind = 'access_granted' AND created_at > ?",
    [p.id, new Date(Date.now() - 3_600_000).toISOString()],
  );
  if ((recent?.n ?? 0) >= MAX_RESENDS_PER_HOUR) throw new AppError('Você já reenviou este acesso várias vezes. Tente de novo em uma hora.', 429, 'rate_limited');

  let payment = p;
  if (to !== p.customer_email) {
    payment = { ...p, customer_email: to };
    // O endereço errado pode ser de outra pessoa: ela não fica com o acesso desta compra.
    await revokeForPayment(p, 'removed');
    await db().run('UPDATE payments SET customer_email = ?, updated_at = ? WHERE id = ? AND merchant_id = ?', [to, nowIso(), p.id, merchant.id]);
    await db().run("UPDATE email_outbox SET status = 'failed', last_error = 'replaced' WHERE payment_id = ? AND kind = 'access_granted' AND status = 'queued'", [p.id]);
  }
  const access = await accessFor(product, async () => {
    const student = await upsertStudent(to, p.customer_name);
    if (!(await enrollmentForPayment(product, payment))) {
      if (to === p.customer_email) throw new AppError('Este aluno está bloqueado. Libere o acesso dele na lista de alunos antes de reenviar.', 409, 'student_blocked');
      await enroll(product, student, p.id);
    }
    return student;
  });
  if (!access) throw new AppError('Este produto ainda não tem link de acesso. Cadastre em Produtos, na página Entrega.', 400, 'no_delivery');
  const sent = await sendQueued(await queueAccessEmail(merchant, product, access, to, p.customer_name, payment));
  await audit({ merchantId: merchant.id, actorType: 'merchant', actorId, action: 'payment.access_resent', target: p.id, details: { changedEmail: to !== p.customer_email } });
  return { to, sent };
}

/* ----------------------------- Alunos no painel ----------------------------- */

async function invite(merchant: MerchantRow, product: ProductRow, student: Student): Promise<boolean> {
  const access = { student, url: accessLinkMark(student.id, product.id) };
  return sendQueued(await queueAccessEmail(merchant, product, access, student.email, student.name, null));
}

/** Libera a área para alguém sem compra (bônus, equipe, venda feita por fora) e manda o convite. */
export async function addStudent(merchant: MerchantRow, product: ProductRow, email: string, name: string, actorId: string): Promise<boolean> {
  const student = await upsertStudent(email, name);
  await enroll(product, student, null);
  await audit({ merchantId: merchant.id, actorType: 'merchant', actorId, action: 'area.student_added', target: product.id });
  return invite(merchant, product, student);
}

export async function resendInvite(merchant: MerchantRow, product: ProductRow, enrollmentId: string): Promise<boolean> {
  const e = await getEnrollment(merchant.id, enrollmentId);
  if (!e || e.product_id !== product.id) throw new AppError('Aluno não encontrado.', 404, 'not_found');
  if (e.status !== 'active') throw new AppError('Libere o acesso deste aluno antes de reenviar.', 409, 'student_blocked');
  const recent = await db().first<{ n: number }>(
    "SELECT COUNT(*) AS n FROM email_outbox WHERE merchant_id = ? AND to_email = ? AND kind = 'access_invite' AND created_at > ?",
    [merchant.id, e.email, new Date(Date.now() - 3_600_000).toISOString()],
  );
  if ((recent?.n ?? 0) >= MAX_RESENDS_PER_HOUR) throw new AppError('Você já reenviou este acesso várias vezes. Tente de novo em uma hora.', 429, 'rate_limited');
  return invite(merchant, product, { id: e.student_id, email: e.email, name: e.name });
}

/** Libera a área para quem comprou antes de ela existir. Vai em lotes, para caber no tempo da requisição. */
export async function releasePastBuyers(merchant: MerchantRow, product: ProductRow, actorId: string): Promise<{ released: number; left: number }> {
  const buyers = await buyersWithoutAccess(product);
  const batch = buyers.slice(0, PAST_BUYERS_BATCH);
  const release = async (p: PaymentRow) => {
    const student = await upsertStudent(p.customer_email!, p.customer_name);
    await enroll(product, student, p.id);
    await queueAccessEmail(merchant, product, { student, url: accessLinkMark(student.id, product.id) }, student.email, p.customer_name, p);
  };
  for (let i = 0; i < batch.length; i += PARALLEL) await Promise.all(batch.slice(i, i + PARALLEL).map(release));
  await audit({ merchantId: merchant.id, actorType: 'merchant', actorId, action: 'area.past_buyers_released', target: product.id, details: { count: batch.length } });
  return { released: batch.length, left: buyers.length - batch.length };
}
