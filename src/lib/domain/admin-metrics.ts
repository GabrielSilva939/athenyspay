import { db } from '../db';
import { formatBRL, nowIso } from '../util';

export const ADMIN_PERIODS = [
  { id: 'hoje', label: 'Hoje' },
  { id: '7', label: '7 dias' },
  { id: '30', label: '30 dias' },
  { id: '90', label: '90 dias' },
  { id: 'tudo', label: 'Tudo' },
] as const;
export type AdminPeriod = (typeof ADMIN_PERIODS)[number]['id'];

export function parsePeriod(value: string | undefined): AdminPeriod {
  return (ADMIN_PERIODS.find((p) => p.id === value)?.id ?? '30') as AdminPeriod;
}

/** Início do período. "Hoje" começa à meia-noite de Brasília (UTC-3, sem horário de verão). */
export function periodStart(period: AdminPeriod, now = Date.now()): string | null {
  if (period === 'tudo') return null;
  if (period === 'hoje') {
    const brt = new Date(now - 3 * 3600_000);
    return new Date(Date.UTC(brt.getUTCFullYear(), brt.getUTCMonth(), brt.getUTCDate(), 3)).toISOString();
  }
  return new Date(now - Number(period) * 86_400_000).toISOString();
}

export interface AdminOverview {
  sellers: { total: number; active: number; inactive: number; pendingReview: number; incomplete: number };
  withdrawalsPending: { count: number; cents: number };
  withdrawalsApproved: { count: number; cents: number };
  period: { billedCents: number; billedCount: number; platformCents: number; pixFeesCents: number; withdrawalFeesCents: number };
}

/**
 * Números da plataforma. Cadastros e saques são o estado atual.
 * Faturado = cobranças pagas no período (reembolsadas ficam de fora).
 * Minha parte = taxas lançadas no período (Pix e saque), que não são devolvidas em reembolso.
 */
export async function getAdminOverview(period: AdminPeriod): Promise<AdminOverview> {
  const since = periodStart(period);
  const now = new Date().toISOString();
  const billedWhere = since ? 'status = ? AND paid_at >= ? AND paid_at <= ?' : 'status = ? AND paid_at <= ?';
  const billedParams = since ? ['paid', since, now] : ['paid', now];
  const feeWhere = since ? "type = 'fee' AND created_at >= ? AND created_at <= ?" : "type = 'fee' AND created_at <= ?";
  const feeParams = since ? [since, now] : [now];

  const [byStatus, billed, fees, wPending, wApproved] = await Promise.all([
    db().all<{ status: string; c: number }>(
      'SELECT m.status, COUNT(*) AS c FROM merchants m LEFT JOIN merchant_controls k ON k.merchant_id = m.id WHERE k.closed_at IS NULL GROUP BY m.status',
    ),
    db().first<{ n: number; gross: number }>(
      `SELECT COUNT(*) AS n, COALESCE(SUM(amount_cents), 0) AS gross FROM payments WHERE ${billedWhere}`,
      billedParams,
    ),
    db().first<{ total: number; wfee: number }>(
      `SELECT COALESCE(SUM(-amount_cents), 0) AS total,
              COALESCE(SUM(CASE WHEN ref_id LIKE '%:wfee' THEN -amount_cents ELSE 0 END), 0) AS wfee
       FROM ledger_entries WHERE ${feeWhere}`,
      feeParams,
    ),
    db().first<{ c: number; s: number }>("SELECT COUNT(*) AS c, COALESCE(SUM(amount_cents), 0) AS s FROM withdrawals WHERE status = 'requested'"),
    db().first<{ c: number; s: number }>("SELECT COUNT(*) AS c, COALESCE(SUM(amount_cents), 0) AS s FROM withdrawals WHERE status = 'approved'"),
  ]);

  const c = Object.fromEntries(byStatus.map((r) => [r.status, Number(r.c)]));
  const total = byStatus.reduce((a, r) => a + Number(r.c), 0);
  const totalFees = Number(fees?.total ?? 0);
  const withdrawalFees = Number(fees?.wfee ?? 0);
  return {
    sellers: {
      total,
      active: c.approved ?? 0,
      inactive: (c.suspended ?? 0) + (c.rejected ?? 0),
      pendingReview: c.under_review ?? 0,
      incomplete: c.incomplete ?? 0,
    },
    withdrawalsPending: { count: Number(wPending?.c ?? 0), cents: Number(wPending?.s ?? 0) },
    withdrawalsApproved: { count: Number(wApproved?.c ?? 0), cents: Number(wApproved?.s ?? 0) },
    period: {
      billedCents: Number(billed?.gross ?? 0),
      billedCount: Number(billed?.n ?? 0),
      platformCents: totalFees,
      pixFeesCents: totalFees - withdrawalFees,
      withdrawalFeesCents: withdrawalFees,
    },
  };
}

export interface HubTotals {
  /** Desde o começo da plataforma. */
  soldCents: number;
  soldCount: number;
  todayCents: number;
  todayCount: number;
  /** Pix pagos entre os que já encerraram, no período. `null` sem nenhum. */
  conversion: number | null;
  /** Soma dos saldos: dinheiro dos sellers que ainda está com a Athenys. */
  owedCents: number;
  /** Conversas de suporte esperando resposta. */
  tickets: number;
  /** Vendido ontem até este mesmo horário, para comparar com hoje. */
  yesterdayCents: number;
  acquirers: { provider: string; cents: number; paid: number; total: number }[];
}

/** Números da abertura do painel. O dia é o de Brasília. */
export async function getHubTotals(period: AdminPeriod): Promise<HubTotals> {
  const since = periodStart(period) ?? '';
  const today = periodStart('hoje')!;
  const dayAgo = (iso: string) => new Date(Date.parse(iso) - 86_400_000).toISOString();
  const ended = `NOT (p.status = 'pending' AND p.expires_at > ?)`;
  const [sold, conv, owed, tickets, acquirers] = await Promise.all([
    db().first<{ cents: number; n: number; t_cents: number; t_n: number; y_cents: number }>(
      `SELECT COALESCE(SUM(amount_cents), 0) AS cents, COUNT(*) AS n, COALESCE(SUM(CASE WHEN paid_at >= ? THEN amount_cents END), 0) AS t_cents,
              COALESCE(SUM(paid_at >= ?), 0) AS t_n, COALESCE(SUM(CASE WHEN paid_at >= ? AND paid_at <= ? THEN amount_cents END), 0) AS y_cents
         FROM payments WHERE status = 'paid'`,
      [today, today, dayAgo(today), dayAgo(nowIso())],
    ),
    db().first<{ paid: number | null; total: number }>(`SELECT SUM(p.paid_at IS NOT NULL) AS paid, COUNT(*) AS total FROM payments p WHERE p.created_at >= ? AND ${ended}`, [since, nowIso()]),
    db().first<{ cents: number }>('SELECT COALESCE(SUM(amount_cents), 0) AS cents FROM ledger_entries'),
    db().first<{ n: number }>(`SELECT COUNT(*) AS n FROM support_tickets WHERE status = 'open'`),
    db().all<{ provider: string; cents: number; paid: number; total: number }>(
      `SELECT r.provider, COALESCE(SUM(CASE WHEN p.status = 'paid' THEN p.amount_cents END), 0) AS cents, SUM(p.paid_at IS NOT NULL) AS paid, COUNT(*) AS total
         FROM payment_provider_refs r JOIN payments p ON p.id = r.payment_id WHERE p.created_at >= ? AND ${ended} GROUP BY r.provider`,
      [since, nowIso()],
    ),
  ]);
  return {
    soldCents: Number(sold?.cents ?? 0),
    soldCount: Number(sold?.n ?? 0),
    todayCents: Number(sold?.t_cents ?? 0),
    todayCount: Number(sold?.t_n ?? 0),
    conversion: conv?.total ? Number(conv.paid) / Number(conv.total) : null,
    owedCents: Number(owed?.cents ?? 0),
    tickets: Number(tickets?.n ?? 0),
    yesterdayCents: Number(sold?.y_cents ?? 0),
    acquirers,
  };
}

/** Filas do menu: o que espera uma ação da equipe. */
export async function getQueues(): Promise<{ review: number; withdrawals: number; tickets: number }> {
  const r = await db().first<{ review: number; withdrawals: number; tickets: number }>(
    `SELECT (SELECT COUNT(*) FROM merchants WHERE status = 'under_review') AS review,
            (SELECT COUNT(*) FROM withdrawals WHERE status IN ('requested', 'approved')) AS withdrawals,
            (SELECT COUNT(*) FROM support_tickets WHERE status = 'open') AS tickets`,
  );
  return { review: Number(r?.review ?? 0), withdrawals: Number(r?.withdrawals ?? 0), tickets: Number(r?.tickets ?? 0) };
}

export interface SellerFeeRow { id: string; brand_name: string; email: string; status: string; fee_bps: number; fixed_fee_cents: number; sold: number; fees: number }

/** Taxa que está valendo no Pix de cada seller e quanto ela rendeu em 30 dias. */
export async function listSellerFees(q = ''): Promise<SellerFeeRow[]> {
  const term = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  return db().all<SellerFeeRow>(
    `SELECT m.id, m.brand_name, u.email, m.status, COALESCE(t.fee_bps, m.fee_bps) AS fee_bps, COALESCE(t.fixed_fee_cents, m.fixed_fee_cents) AS fixed_fee_cents,
            COALESCE(x.sold, 0) AS sold, COALESCE(x.fees, 0) AS fees
       FROM merchants m JOIN users u ON u.id = m.user_id
       LEFT JOIN merchant_method_terms t ON t.merchant_id = m.id AND t.method = 'pix'
       LEFT JOIN merchant_controls c ON c.merchant_id = m.id
       LEFT JOIN (SELECT merchant_id, SUM(amount_cents) AS sold, SUM(fee_cents) AS fees FROM payments WHERE status = 'paid' AND paid_at >= ? GROUP BY merchant_id) x ON x.merchant_id = m.id
      WHERE c.closed_at IS NULL AND (? = '' OR LOWER(m.brand_name) LIKE LOWER(?) ESCAPE '\\' OR LOWER(u.email) LIKE LOWER(?) ESCAPE '\\')
      ORDER BY sold DESC, m.brand_name LIMIT 300`,
    [periodStart('30'), q, term, term],
  );
}

/** Tamanho do banco, para a tela de segurança. */
export async function databaseTotals(): Promise<{ engine: string; sellers: number; payments: number; entries: number }> {
  const r = await db().first<{ sellers: number; payments: number; entries: number }>(
    'SELECT (SELECT COUNT(*) FROM merchants) AS sellers, (SELECT COUNT(*) FROM payments) AS payments, (SELECT COUNT(*) FROM ledger_entries) AS entries',
  );
  return { engine: process.env.CLOUDFLARE_D1_DATABASE_ID ? 'Cloudflare D1' : 'SQLite (local)', sellers: Number(r?.sellers ?? 0), payments: Number(r?.payments ?? 0), entries: Number(r?.entries ?? 0) };
}

/** Uma barra do gráfico: Pix gerados naquela hora, dia ou mês, e quantos deles foram pagos. */
export interface VolumeBucket { key: string; label: string; count: number; cents: number; paidCount: number; paidCents: number }

export interface HubVolume {
  buckets: VolumeBucket[];
  created: { count: number; cents: number };
  paid: { count: number; cents: number };
  waiting: { count: number; cents: number };
  expired: { count: number; cents: number };
  refunded: { count: number; cents: number };
  /** Pix gerados no período anterior, do mesmo tamanho. `null` em "Tudo". */
  previousCents: number | null;
  /** Do clique ao pagamento, só nos checkouts por link: a cobrança feita pela API ou pelo painel não tem visita. */
  funnel: { visits: number; created: number; paid: number };
  sellers: { id: string; name: string; cents: number; count: number }[];
}

const UNIT = { hoje: 'hour', tudo: 'month' } as const;

/** Volume de transações do período, contado pela hora em que o Pix foi gerado (horário de Brasília). */
export async function getHubVolume(period: AdminPeriod, now = Date.now()): Promise<HubVolume> {
  const unit = period === 'hoje' || period === 'tudo' ? UNIT[period] : 'day';
  // Em 7, 30 e 90 dias o gráfico começa à meia-noite do primeiro dia, para a primeira barra ser um dia inteiro.
  const midnight = Date.parse(periodStart('hoje', now)!);
  const from = unit === 'month' ? null : unit === 'hour' ? midnight : midnight - (Number(period) - 1) * 86_400_000;
  const since = from === null ? '' : new Date(from).toISOString();
  const nowStr = new Date(now).toISOString();
  const format = { hour: '%Y-%m-%dT%H', day: '%Y-%m-%d', month: '%Y-%m' }[unit];
  const [rows, previous, visits, link, sellers] = await Promise.all([
    db().all<{ key: string; status: string; n: number; cents: number }>(
      `SELECT strftime('${format}', created_at, '-3 hours') AS key, CASE WHEN status = 'pending' AND expires_at <= ? THEN 'expired' ELSE status END AS status,
              COUNT(*) AS n, SUM(amount_cents) AS cents FROM payments WHERE created_at >= ? GROUP BY 1, 2`,
      [nowStr, since],
    ),
    from === null ? null : db().first<{ cents: number }>(
      'SELECT COALESCE(SUM(amount_cents), 0) AS cents FROM payments WHERE created_at >= ? AND created_at < ?',
      [new Date(from - (now - from)).toISOString(), since],
    ),
    db().first<{ n: number }>('SELECT COUNT(*) AS n FROM tracking_visits WHERE created_at >= ?', [since]),
    db().first<{ n: number; paid: number | null }>('SELECT COUNT(*) AS n, SUM(paid_at IS NOT NULL) AS paid FROM payments WHERE payment_link_id IS NOT NULL AND created_at >= ?', [since]),
    db().all<{ id: string; name: string; cents: number; count: number }>(
      `SELECT m.id, m.brand_name AS name, SUM(p.amount_cents) AS cents, COUNT(*) AS count FROM payments p JOIN merchants m ON m.id = p.merchant_id
        WHERE p.status = 'paid' AND p.created_at >= ? GROUP BY m.id ORDER BY cents DESC LIMIT 5`,
      [since],
    ),
  ]);

  const map = new Map<string, VolumeBucket>();
  const add = (key: string, label: string) => map.set(key, { key, label, count: 0, cents: 0, paidCount: 0, paidCents: 0 });
  const brt = (t: number) => new Date(t - 3 * 3600_000).toISOString();
  if (unit === 'hour') for (let h = 0; h < 24; h++) add(`${brt(midnight).slice(0, 10)}T${String(h).padStart(2, '0')}`, `${h}h`);
  else if (unit === 'day') for (let t = from!; t <= midnight; t += 86_400_000) add(brt(t).slice(0, 10), brt(t).slice(5, 10).split('-').reverse().join('/'));
  else {
    const last = brt(now).slice(0, 7);
    let key = rows.map((r) => r.key).sort()[0] ?? last;
    for (let i = 0; i < 120 && key <= last; i++) {
      add(key, key.split('-').reverse().join('/'));
      const [y, m] = key.split('-').map(Number);
      key = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
    }
  }

  const zero = () => ({ count: 0, cents: 0 });
  const out = { created: zero(), paid: zero(), waiting: zero(), expired: zero(), refunded: zero() };
  const NAME: Record<string, 'paid' | 'waiting' | 'expired' | 'refunded'> = { paid: 'paid', pending: 'waiting', expired: 'expired', refunded: 'refunded' };
  for (const r of rows) {
    const n = Number(r.n);
    const cents = Number(r.cents);
    for (const t of [out.created, out[NAME[r.status]]]) { t.count += n; t.cents += cents; }
    const b = map.get(r.key);
    if (!b) continue;
    b.count += n;
    b.cents += cents;
    if (r.status === 'paid') { b.paidCount += n; b.paidCents += cents; }
  }
  return {
    buckets: [...map.values()],
    ...out,
    previousCents: previous ? Number(previous.cents) : null,
    funnel: { visits: Number(visits?.n ?? 0), created: Number(link?.n ?? 0), paid: Number(link?.paid ?? 0) },
    sellers: sellers.map((s) => ({ ...s, cents: Number(s.cents), count: Number(s.count) })),
  };
}

export interface PendingWithdrawal { id: string; brand_name: string; amount_cents: number; status: 'requested' | 'approved'; created_at: string }

/** Saques que esperam a equipe, do mais antigo para o mais novo. */
export async function pendingWithdrawals(limit = 4): Promise<PendingWithdrawal[]> {
  return db().all<PendingWithdrawal>(
    `SELECT w.id, m.brand_name, w.amount_cents, w.status, w.created_at FROM withdrawals w JOIN merchants m ON m.id = w.merchant_id
      WHERE w.status IN ('requested', 'approved') ORDER BY w.created_at LIMIT ?`,
    [limit],
  );
}

export interface HubNotice { key: string; title: string; body: string; href: string }

/** O que chegou por último e ainda espera a equipe. A tela aberta mostra um aviso clicável para cada item novo. */
export async function latestNotices(): Promise<HubNotice[]> {
  const rows = await db().all<{ kind: string; id: string; name: string; cents: number | null; at: string }>(
    `SELECT * FROM (SELECT 'saque' AS kind, w.id, m.brand_name AS name, w.amount_cents AS cents, w.created_at AS at FROM withdrawals w JOIN merchants m ON m.id = w.merchant_id WHERE w.status = 'requested' ORDER BY w.created_at DESC LIMIT 5)
     UNION ALL SELECT * FROM (SELECT 'suporte', t.id, m.brand_name, NULL, t.updated_at FROM support_tickets t JOIN merchants m ON m.id = t.merchant_id WHERE t.status = 'open' ORDER BY t.updated_at DESC LIMIT 5)
     UNION ALL SELECT * FROM (SELECT 'cadastro', m.id, m.brand_name, NULL, m.updated_at FROM merchants m WHERE m.status = 'under_review' ORDER BY m.updated_at DESC LIMIT 5)`,
  );
  return rows.map((r) => ({
    key: `${r.kind}:${r.id}${r.kind === 'suporte' ? `:${r.at}` : ''}`,
    title: r.kind === 'saque' ? 'Pedido de saque' : r.kind === 'suporte' ? 'Mensagem no suporte' : 'Cadastro para aprovar',
    body: r.cents ? `${r.name} · ${formatBRL(Number(r.cents))}` : r.name,
    href: r.kind === 'saque' ? `/login/hub/saques#${r.id}` : r.kind === 'suporte' ? `/login/hub/suporte?id=${r.id}` : `/login/hub/sellers/${r.id}`,
  }));
}
