import webpush from 'web-push';
import { db } from '../db';
import { AppError, formatBRL, newId, nowIso } from '../util';

/**
 * Notificações push para o app instalado (PWA no iPhone e Android/desktop).
 * Eventos enviados aos usuários com acesso à loja: venda pendente, venda aprovada, saque solicitado e saque aprovado.
 * Nunca lança erro para o fluxo de pagamento: falha de push só é registrada no log.
 */

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
  /** 'sale': o painel aberto toca o som de venda (vale para todos os avisos). */
  sound?: 'sale';
}

export interface PushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

type Sub = { id: string; endpoint: string; p256dh: string; auth: string };
type Sender = (sub: PushSubscriptionInput, payload: PushPayload) => Promise<void>;

export function pushConfig(): { publicKey: string; configured: boolean } {
  const publicKey = process.env.VAPID_PUBLIC_KEY ?? '';
  const configured = Boolean(publicKey && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT);
  return { publicKey, configured };
}

let sender: Sender = async (sub, payload) => {
  const cfg = pushConfig();
  webpush.setVapidDetails(process.env.VAPID_SUBJECT as string, cfg.publicKey, process.env.VAPID_PRIVATE_KEY as string);
  await webpush.sendNotification(
    { endpoint: sub.endpoint, keys: sub.keys },
    JSON.stringify(payload),
    // urgency 'high': o celular entrega na hora mesmo com a tela apagada (sem isso o Android segura até a pessoa mexer no aparelho).
    { TTL: 60 * 60 * 24, urgency: 'high' },
  );
};

/** Permite trocar o envio real por um falso nos testes. */
export function setPushSenderForTests(fn: Sender | null): void {
  sender = fn ?? (sender as Sender);
}

/* ---------------- Mensagens ---------------- */

// Textos curtos, no padrão das plataformas de venda: o nome do app já aparece no topo da notificação.
export const pushMessages = {
  paymentPending: (p: { id: string; amount_cents: number; customer_name: string }): PushPayload => ({
    title: 'Venda pendente',
    body: `Pix gerado no valor de ${formatBRL(p.amount_cents)}`,
    url: '/dashboard/cobrancas',
    tag: `payment:${p.id}`,
    sound: 'sale',
  }),
  paymentApproved: (p: { id: string; amount_cents: number; fee_cents?: number | null; customer_name: string }): PushPayload => ({
    title: 'Venda aprovada!',
    body: `Valor: ${formatBRL(p.amount_cents - (p.fee_cents ?? 0))}`,
    url: '/dashboard/cobrancas',
    tag: `payment:${p.id}`,
    sound: 'sale',
  }),
  withdrawalRequested: (id: string, amountCents: number): PushPayload => ({
    title: 'Saque solicitado',
    body: `Valor: ${formatBRL(amountCents)}`,
    url: '/dashboard/financeiro',
    tag: `withdrawal:${id}`,
    sound: 'sale',
  }),
  withdrawalApproved: (id: string, amountCents: number): PushPayload => ({
    title: 'Saque aprovado',
    body: `Valor: ${formatBRL(amountCents)}`,
    url: '/dashboard/financeiro',
    tag: `withdrawal:${id}`,
    sound: 'sale',
  }),
  withdrawalPaid: (id: string, amountCents: number): PushPayload => ({
    title: 'Saque realizado',
    body: `${formatBRL(amountCents)} enviado para sua chave Pix`,
    url: '/dashboard/financeiro',
    tag: `withdrawal:${id}`,
    sound: 'sale',
  }),
  withdrawalRejected: (id: string, amountCents: number): PushPayload => ({
    title: 'Saque recusado',
    body: `${formatBRL(amountCents)} voltou para o seu saldo`,
    url: '/dashboard/financeiro',
    tag: `withdrawal:${id}`,
    sound: 'sale',
  }),
  /** Aviso de teste, igual ao real, com valor sorteado e a marca "(teste)". Cada um tem tag própria para não substituir o anterior. */
  test: (step: number): PushPayload => {
    const { kind, base } = TEST_SALES[step % TEST_SALES.length];
    const p = { id: `teste-${step}-${Date.now()}`, amount_cents: Math.round(base * (0.8 + Math.random() * 0.4)) * 100 - 10, customer_name: '' };
    const message = kind === 'pending' ? pushMessages.paymentPending(p) : pushMessages.paymentApproved(p);
    return { ...message, body: `${message.body} (teste)`, url: '/dashboard/notificacoes' };
  },
};

/** Sequência do teste: alterna venda pendente e aprovada, com faixas de valor (em reais) que não se repetem. */
const TEST_SALES: { kind: 'pending' | 'approved'; base: number }[] = [
  { kind: 'pending', base: 60 },
  { kind: 'approved', base: 100 },
  { kind: 'pending', base: 200 },
  { kind: 'approved', base: 350 },
  { kind: 'pending', base: 700 },
  { kind: 'approved', base: 1300 },
];

/* ---------------- Inscrições ---------------- */

function validSubscription(sub: PushSubscriptionInput): boolean {
  return (
    typeof sub?.endpoint === 'string' &&
    sub.endpoint.startsWith('https://') &&
    sub.endpoint.length <= 2000 &&
    typeof sub.keys?.p256dh === 'string' &&
    typeof sub.keys?.auth === 'string' &&
    sub.keys.p256dh.length > 0 &&
    sub.keys.auth.length > 0
  );
}

export async function savePushSubscription(userId: string, sub: PushSubscriptionInput, userAgent: string | null): Promise<void> {
  if (!validSubscription(sub)) throw new AppError('Inscrição de notificações inválida.', 400, 'invalid_subscription');
  await db().run(
    `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, user_agent, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh,
       auth = excluded.auth, user_agent = excluded.user_agent`,
    [newId('psh'), userId, sub.endpoint, sub.keys.p256dh, sub.keys.auth, userAgent?.slice(0, 300) ?? null, nowIso()],
  );
}

export async function removePushSubscription(userId: string, endpoint: string): Promise<void> {
  await db().run('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?', [userId, endpoint]);
}

export async function countUserSubscriptions(userId: string): Promise<number> {
  const row = await db().first<{ n: number }>('SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id = ?', [userId]);
  return Number(row?.n ?? 0);
}

/* ---------------- Envio ---------------- */

async function deliver(subs: Sub[], payload: PushPayload): Promise<{ sent: number; removed: number; failed: number }> {
  let sent = 0;
  let removed = 0;
  let failed = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await sender({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload);
        sent += 1;
      } catch (err) {
        const status = (err as { statusCode?: number })?.statusCode;
        // 404/410: o serviço de push não reconhece mais a inscrição (app removido ou permissão revogada).
        if (status === 404 || status === 410) {
          await db().run('DELETE FROM push_subscriptions WHERE id = ?', [s.id]);
          removed += 1;
        } else {
          failed += 1;
          console.error('[push] falha ao enviar', status ?? '', (err as Error)?.message);
        }
      }
    }),
  );
  return { sent, removed, failed };
}

/** Envia a notificação a todos os dispositivos inscritos de quem tem acesso à loja (dono e equipe). Nunca lança erro. */
export async function notifyMerchantUsers(merchantId: string, payload: PushPayload): Promise<void> {
  try {
    if (!pushConfig().configured) return;
    const subs = await db().all<Sub>(
      `SELECT s.id, s.endpoint, s.p256dh, s.auth FROM push_subscriptions s
       WHERE s.user_id IN (
         SELECT user_id FROM merchant_members WHERE merchant_id = ?
         UNION
         SELECT user_id FROM merchants WHERE id = ?
       )`,
      [merchantId, merchantId],
    );
    if (subs.length === 0) return;
    await deliver(subs, payload);
  } catch (err) {
    console.error('[push] falha ao notificar a loja', err);
  }
}

/* ---------------- Avisos para quem cuida da plataforma ---------------- */

type AdminSub = { endpoint: string; user_id: string; p256dh: string; auth: string };

/** Avisa os aparelhos das contas administrativas (entradas no painel, saques, chamados, cadastros). Nunca lança erro. */
export async function notifyAdmins(payload: PushPayload, onlyUserId?: string): Promise<number> {
  try {
    if (!pushConfig().configured) return 0;
    const subs = await db().all<AdminSub>(
      `SELECT s.* FROM admin_push s JOIN users u ON u.id = s.user_id AND u.role = 'admin'
         LEFT JOIN admin_access a ON a.user_id = u.id
        WHERE COALESCE(a.restricted, 0) = 0${onlyUserId ? ' AND s.user_id = ?' : ''}`,
      onlyUserId ? [onlyUserId] : [],
    );
    const sent = await Promise.all(subs.map(async (s) => {
      try {
        await sender({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload);
        return true;
      } catch (err) {
        const status = (err as { statusCode?: number })?.statusCode;
        if (status === 404 || status === 410) await db().run('DELETE FROM admin_push WHERE endpoint = ?', [s.endpoint]);
        else console.error('[push] falha ao avisar a equipe', status ?? '', (err as Error)?.message);
        return false;
      }
    }));
    return sent.filter(Boolean).length;
  } catch (err) {
    console.error('[push] falha ao avisar a equipe', err);
    return 0;
  }
}

export async function saveAdminPush(userId: string, sub: PushSubscriptionInput, userAgent: string | null): Promise<void> {
  if (!validSubscription(sub)) throw new AppError('Inscrição de notificações inválida.', 400, 'invalid_subscription');
  await db().run(
    `INSERT INTO admin_push (endpoint, user_id, p256dh, auth, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent`,
    [sub.endpoint, userId, sub.keys.p256dh, sub.keys.auth, userAgent?.slice(0, 300) ?? null, nowIso()],
  );
}

export async function removeAdminPush(userId: string, endpoint: string): Promise<void> {
  await db().run('DELETE FROM admin_push WHERE user_id = ? AND endpoint = ?', [userId, endpoint]);
}

export async function hasAdminPush(userId: string, endpoint: string): Promise<boolean> {
  return !!(await db().first('SELECT endpoint FROM admin_push WHERE user_id = ? AND endpoint = ?', [userId, endpoint]));
}

/** Envia uma notificação de teste aos aparelhos do próprio usuário. */
export async function sendTestToUser(userId: string, step = 1): Promise<{ sent: number; removed: number; failed: number }> {
  if (!pushConfig().configured) throw new AppError('As notificações ainda não estão configuradas neste ambiente.', 503, 'push_unavailable');
  const subs = await db().all<Sub>('SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?', [userId]);
  if (subs.length === 0) throw new AppError('Nenhum aparelho com notificações ativas.', 404, 'not_found');
  return deliver(subs, pushMessages.test(step));
}
