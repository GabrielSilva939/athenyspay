import Form from 'next/form';
import Link from 'next/link';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { HUB } from '@/lib/domain/hub';
import { periodStart } from '@/lib/domain/admin-metrics';
import { Seg } from '@/components/seg';
import { RememberList, RowLink } from '@/components/hub-list';
import { Empty, Flash, MerchantBadge, PageHead } from '@/components/ui';
import { ago, formatBRL, formatDateTime } from '@/lib/util';
import type { MerchantRow } from '@/lib/types';

export const dynamic = 'force-dynamic';

const FILTERS = [
  ['', 'Todos'],
  ['under_review', 'Para aprovar'],
  ['approved', 'Ativos'],
  ['incomplete', 'Incompletos'],
  ['rejected', 'Rejeitados'],
  ['suspended', 'Bloqueados'],
  ['excluidas', 'Excluídos'],
] as const;

type Row = MerchantRow & { email: string; balance: number; sold: number; person_name: string | null; closed_at: string | null; closed_email: string | null };

export default async function HubSellers({ searchParams }: { searchParams: Promise<{ status?: string; q?: string; ok?: string; erro?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const status = FILTERS.find(([v]) => v === sp.status)?.[0] ?? '';
  // Busca por loja, e-mail, responsável ou razão social. Os curingas % e _ são tratados como texto comum.
  const q = (sp.q ?? '').trim().slice(0, 80);
  const term = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  const closed = status === 'excluidas';
  const where = [`k.closed_at IS ${closed ? 'NOT ' : ''}NULL`];
  const params: string[] = [];
  if (status && !closed) {
    where.push('m.status = ?');
    params.push(status);
  }
  if (q) {
    const fields = ['m.brand_name', 'COALESCE(k.closed_email, u.email)', "COALESCE(p.responsible_name, '')", "COALESCE(m.legal_name, '')"];
    where.push(`(${fields.map((f) => `LOWER(${f}) LIKE LOWER(?) ESCAPE '\\'`).join(' OR ')})`);
    params.push(...fields.map(() => term));
  }
  const rows = await db().all<Row>(
    `SELECT m.*, u.email, k.closed_at, k.closed_email, p.responsible_name AS person_name, COALESCE(t.fee_bps, m.fee_bps) AS fee_bps,
            COALESCE(t.fixed_fee_cents, m.fixed_fee_cents) AS fixed_fee_cents, COALESCE(l.balance, 0) AS balance, COALESCE(s.sold, 0) AS sold
       FROM merchants m JOIN users u ON u.id = m.user_id
       LEFT JOIN merchant_profiles p ON p.merchant_id = m.id
       LEFT JOIN merchant_method_terms t ON t.merchant_id = m.id AND t.method = 'pix'
       LEFT JOIN merchant_controls k ON k.merchant_id = m.id
       LEFT JOIN (SELECT merchant_id, SUM(amount_cents) AS balance FROM ledger_entries GROUP BY merchant_id) l ON l.merchant_id = m.id
       LEFT JOIN (SELECT merchant_id, SUM(amount_cents) AS sold FROM payments WHERE status = 'paid' AND paid_at >= ? GROUP BY merchant_id) s ON s.merchant_id = m.id
      WHERE ${where.join(' AND ')}
      ORDER BY sold DESC, m.updated_at DESC LIMIT 300`,
    [periodStart('30'), ...params],
  );
  const href = (v: string) => {
    const s = new URLSearchParams({ ...(v && { status: v }), ...(q && { q }) }).toString();
    return `${HUB}/sellers${s ? `?${s}` : ''}`;
  };

  // Quem espera aprovação fica em cima, do mais antigo para o mais novo. A tabela mostra o resto.
  const queue = closed ? [] : rows.filter((m) => m.status === 'under_review').sort((a, b) => a.updated_at.localeCompare(b.updated_at));
  const rest = closed ? rows : rows.filter((m) => m.status !== 'under_review');

  return (
    <>
      <RememberList />
      <PageHead title="Sellers" description="Aprove cadastros, mude taxas, bloqueie ou exclua contas." />
      <Flash ok={sp.ok} erro={sp.erro} />
      <div className="hub-tools">
        <Seg as="nav" aria-label="Situação">{FILTERS.map(([v, label]) => <Link key={v} href={href(v)} className={v === status ? 'on' : ''}>{label}</Link>)}</Seg>
        <Form key={q} action={`${HUB}/sellers`} className="hub-find">
          {status ? <input type="hidden" name="status" value={status} /> : null}
          <input type="search" name="q" defaultValue={q} placeholder="Loja, e-mail ou nome" aria-label="Buscar seller" maxLength={80} />
          <button className="btn btn-sm" type="submit">Buscar</button>
        </Form>
      </div>
      {queue.length ? (
        <section className="hub-queue">
          <h2>{queue.length === 1 ? '1 cadastro para aprovar' : `${queue.length} cadastros para aprovar`}</h2>
          {queue.map((m) => (
            <Link key={m.id} href={`${HUB}/sellers/${m.id}`}>
              <span><b>{m.brand_name}</b><small>{m.person_name ?? m.legal_name ?? m.email}</small></span>
              <time dateTime={m.updated_at}>Esperando {ago(m.updated_at)}</time>
              <span className="btn btn-sm">Conferir</span>
            </Link>
          ))}
        </section>
      ) : null}
      {rest.length ? (
        <div className="table-wrap">
          <table className="hub-table hub-sellers">
            <thead><tr><th>Loja</th><th>Responsável</th><th>Situação</th><th className="right">Taxa</th><th className="right">Vendeu em 30 dias</th><th className="right">Saldo</th></tr></thead>
            <tbody>
              {rest.map((m) => (
                <RowLink key={m.id} href={`${HUB}/sellers/${m.id}`}>
                  <td><Link href={`${HUB}/sellers/${m.id}`}><b>{m.brand_name}</b></Link><small>{m.closed_email ?? m.email}</small></td>
                  <td>{m.person_name ?? m.legal_name ?? 'Não informado'}</td>
                  <td>{m.closed_at ? <span className="badge">Excluída em {formatDateTime(m.closed_at).slice(0, 10)}</span> : <MerchantBadge status={m.status} />}</td>
                  <td className="right" data-l="Taxa">{(m.fee_bps / 100).toFixed(2).replace('.', ',')}% + {formatBRL(m.fixed_fee_cents)}</td>
                  <td className="right" data-l="30 dias">{formatBRL(Number(m.sold))}</td>
                  <td className="right" data-l="Saldo">{formatBRL(Number(m.balance))}</td>
                </RowLink>
              ))}
            </tbody>
          </table>
        </div>
      ) : queue.length ? null : <Empty>{q ? `Nenhum seller encontrado para "${q}".` : status === 'under_review' ? 'Nenhum cadastro esperando aprovação.' : 'Nenhum seller nesta situação.'}</Empty>}
    </>
  );
}
