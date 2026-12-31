import Form from 'next/form';
import Link from 'next/link';
import { Seg } from '@/components/seg';
import { requireMerchant } from '@/lib/auth';
import { listPayments, paymentTotals } from '@/lib/domain/payments';
import { formatBRL, parseDateParam } from '@/lib/util';
import { Flash, Money, PageHead, PaymentBadge } from '@/components/ui';
import { CopyButton } from '@/components/client-ui';
import { PeriodMenu } from '@/components/charge-tools';
import type { PaymentRow, PaymentStatus } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Cobranças' };

const PAGE = 20;
const FILTERS: { id: PaymentStatus | ''; label: string }[] = [
  { id: '', label: 'Todas' },
  { id: 'paid', label: 'Pagas' },
  { id: 'pending', label: 'Aguardando' },
  { id: 'expired', label: 'Expiradas' },
  { id: 'refunded', label: 'Reembolsadas' },
];
const EMPTY: Record<PaymentStatus | '', string> = {
  '': 'Nenhuma cobrança ainda.',
  paid: 'Nenhuma cobrança paga.',
  pending: 'Nenhum Pix aguardando pagamento.',
  expired: 'Nenhuma cobrança expirada.',
  refunded: 'Nenhum reembolso.',
};

const TZ = 'America/Sao_Paulo';
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Dia no horário de Brasília, como 2026-12-26. */
const dayKey = (d: Date | string) => new Date(d).toLocaleDateString('en-CA', { timeZone: TZ });
const daysAgo = (n: number) => dayKey(new Date(Date.now() - n * 86_400_000));
const hour = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
const shortDay = (key: string) => key.split('-').reverse().slice(0, 2).join('/');

function dayLabel(key: string): string {
  if (key === daysAgo(0)) return 'Hoje';
  if (key === daysAgo(1)) return 'Ontem';
  const sameYear = key.slice(0, 4) === daysAgo(0).slice(0, 4);
  return new Date(`${key}T12:00:00-03:00`).toLocaleDateString('pt-BR', { timeZone: TZ, day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) });
}

function validDay(raw: string | undefined, end: boolean): string | undefined {
  if (!raw || !DAY.test(raw)) return undefined;
  try {
    return parseDateParam(raw, 'data', end);
  } catch {
    return undefined; // datas inválidas são ignoradas na listagem
  }
}

/** Complemento do status: quando pagou, até quando pode pagar. */
function statusNote(p: PaymentRow): string {
  const at = (iso: string) => (dayKey(iso) === dayKey(p.created_at) ? `às ${hour(iso)}` : `em ${shortDay(dayKey(iso))}, ${hour(iso)}`);
  if (p.status === 'paid' && p.paid_at) return at(p.paid_at);
  if (p.status === 'refunded' && p.refunded_at) return at(p.refunded_at);
  if (p.status === 'pending') return new Date(p.expires_at).getTime() > Date.now() ? `expira ${at(p.expires_at)}` : 'prazo encerrado';
  return '';
}

const initials = (name: string) => {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
};

type Search = { status?: string; q?: string; ok?: string; erro?: string; de?: string; ate?: string; p?: string };

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { merchant } = await requireMerchant();
  const sp = await searchParams;
  const status = FILTERS.find((f) => f.id === sp.status)?.id ?? '';
  const q = (sp.q ?? '').trim().slice(0, 80);
  const createdFrom = validDay(sp.de, false);
  const createdTo = validDay(sp.ate, true);
  const de = createdFrom ? sp.de! : '';
  const ate = createdTo ? sp.ate! : '';
  const filter = { merchantId: merchant.id, search: q, createdFrom, createdTo };
  const asked = Math.max(1, Math.floor(Number(sp.p)) || 1);
  const load = (page: number) => listPayments({ ...filter, status, limit: PAGE, offset: (page - 1) * PAGE });
  const [totals, firstRows] = await Promise.all([paymentTotals(filter), load(asked)]);

  const all = totals.paid.count + totals.pending.count + totals.expired.count + totals.refunded.count;
  const count = (id: PaymentStatus | '') => (id ? totals[id].count : all);
  const pages = Math.max(1, Math.ceil(count(status) / PAGE));
  const page = Math.min(asked, pages);
  const rows = page === asked ? firstRows : await load(page);
  const filtered = !!(q || de || ate);

  const params = (over: Partial<Record<'status' | 'q' | 'de' | 'ate' | 'p', string>> = {}) => {
    const s = new URLSearchParams();
    for (const [k, v] of Object.entries({ status, q, de, ate, ...over })) if (v) s.set(k, v);
    return s.size ? `?${s}` : '';
  };
  const href = (over?: Parameters<typeof params>[0]) => `/dashboard/cobrancas${params(over)}`;

  const periods = [
    { label: 'Todo o período', de: '', ate: '' },
    { label: 'Hoje', de: daysAgo(0), ate: daysAgo(0) },
    { label: 'Últimos 7 dias', de: daysAgo(6), ate: daysAgo(0) },
    { label: 'Últimos 30 dias', de: daysAgo(29), ate: daysAgo(0) },
  ].map((o) => ({ label: o.label, href: href({ de: o.de, ate: o.ate }), on: o.de === de && o.ate === ate }));
  const period = periods.find((o) => o.on)?.label ?? [de && `de ${shortDay(de)}`, ate && `até ${shortDay(ate)}`].filter(Boolean).join(' ');

  const days: { key: string; rows: PaymentRow[] }[] = [];
  for (const p of rows) {
    const key = dayKey(p.created_at);
    if (days[days.length - 1]?.key !== key) days.push({ key, rows: [] });
    days[days.length - 1].rows.push(p);
  }
  const sold = totals.paid.count + totals.refunded.count;

  return (
    <>
      <PageHead
        title="Cobranças"
        description="Veja quem pagou, quem ainda vai pagar e quanto entrou."
        actions={
          <>
            <a className="btn" href={`/dashboard/cobrancas/exportar${params()}`}>Exportar</a>
            <Link className="btn btn-primary" href="/dashboard/cobrancas/nova">+ Nova cobrança</Link>
          </>
        }
      />
      <Flash ok={sp.ok} erro={sp.erro} />

      <dl className="cb-sum">
        <div>
          <dt>Recebido</dt>
          <dd className="gold"><Money cents={totals.paid.amountCents} /></dd>
          <small>Líquido: {formatBRL(totals.paid.amountCents - totals.paid.feeCents)}</small>
        </div>
        <div>
          <dt>Aguardando Pix</dt>
          <dd><Money cents={totals.pending.amountCents} /></dd>
          <small>{totals.pending.count === 1 ? '1 cobrança em aberto' : `${totals.pending.count} cobranças em aberto`}</small>
        </div>
        <div>
          <dt>Pix pagos</dt>
          <dd>{all ? `${Math.round((sold / all) * 100)}%` : '—'}</dd>
          <small>{sold} de {all} gerados</small>
        </div>
        <div>
          <dt>Valor médio</dt>
          <dd>{totals.paid.count ? <Money cents={Math.round(totals.paid.amountCents / totals.paid.count)} /> : '—'}</dd>
          <small>Por cobrança paga</small>
        </div>
      </dl>

      <div className="lk-bar">
        <Seg as="nav" className="ed-chips" aria-label="Filtrar por status">
          {FILTERS.map((f) => (
            <Link key={f.id || 'todas'} href={href({ status: f.id })} className={f.id === status ? 'on' : ''} aria-current={f.id === status ? 'page' : undefined}>
              {f.label} <em>{count(f.id)}</em>
            </Link>
          ))}
        </Seg>
        <div className="cb-tools">
          <PeriodMenu label={period} options={periods} hidden={[{ name: 'status', value: status }, { name: 'q', value: q }].filter((h) => h.value)} de={de} ate={ate} />
          <Form className="lk-search" action="/dashboard/cobrancas">
            {[['status', status], ['de', de], ['ate', ate]].map(([name, value]) => (value ? <input key={name} type="hidden" name={name} value={value} /> : null))}
            <input key={q} type="search" name="q" defaultValue={q} placeholder="Nome, e-mail ou ID" aria-label="Buscar por nome, e-mail ou ID" />
          </Form>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="pl-empty">
          <strong>{filtered ? 'Nada encontrado com estes filtros.' : EMPTY[status]}</strong>
          {filtered ? <p className="small"><Link href="/dashboard/cobrancas">Limpar filtros</Link></p> : status === '' ? <p className="small muted">As vendas dos seus links e produtos aparecem aqui assim que o Pix é gerado.</p> : null}
        </div>
      ) : (
        days.map((d) => (
          <section className="cb-day" key={d.key}>
            <h2>{dayLabel(d.key)}</h2>
            {d.rows.map((p) => {
              const note = statusNote(p);
              return (
                <div className={`cb-row is-${p.status}`} key={p.id}>
                  <span className="cb-avatar" aria-hidden="true">{initials(p.customer_name)}</span>
                  <div className="cb-who">
                    <Link href={`/dashboard/cobrancas/${p.id}`}>{p.customer_name}</Link>
                    <small>{p.description || p.customer_email || 'Cobrança avulsa'}</small>
                  </div>
                  <span className="cb-time">{hour(p.created_at)}</span>
                  <div className="cb-status"><PaymentBadge status={p.status} />{note ? <small>{note}</small> : null}</div>
                  <div className="cb-act">{p.status === 'pending' ? <CopyButton text={p.pix_code} label="Copiar Pix" /> : null}</div>
                  <div className="cb-value">
                    <strong><Money cents={p.amount_cents} /></strong>
                    {p.status === 'paid' ? <small>líquido {formatBRL(p.amount_cents - p.fee_cents)}</small> : null}
                  </div>
                </div>
              );
            })}
          </section>
        ))
      )}

      {pages > 1 ? (
        <nav className="lk-pages" aria-label="Páginas">
          {page > 1 ? <Link className="btn btn-sm" href={href({ p: page > 2 ? String(page - 1) : '' })}>← Anterior</Link> : <span />}
          <span className="small muted">Página {page} de {pages}</span>
          {page < pages ? <Link className="btn btn-sm" href={href({ p: String(page + 1) })}>Próxima →</Link> : <span />}
        </nav>
      ) : null}
    </>
  );
}
