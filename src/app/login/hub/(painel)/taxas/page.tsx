import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';
import { listSellerFees } from '@/lib/domain/admin-metrics';
import { HUB } from '@/lib/domain/hub';
import { getSettings } from '@/lib/domain/settings';
import { WITHDRAWAL_FEE_CENTS, WITHDRAWAL_MIN_CENTS } from '@/lib/pricing';
import { FeeForm } from '@/components/hub-ui';
import { Empty, PageHead } from '@/components/ui';
import { formatBRL } from '@/lib/util';
import { updateDefaultFeeAction, updateFeesAction } from '../../actions';

export const dynamic = 'force-dynamic';

export default async function HubFees({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireAdmin();
  const q = ((await searchParams).q ?? '').trim().slice(0, 80);
  const [rows, s] = await Promise.all([listSellerFees(q), getSettings()]);
  return (
    <>
      <PageHead title="Taxas" description="Mude o número e salve. A próxima cobrança do seller já sai com a taxa nova." />
      <div className="hub-line">
        <span><b>Contas novas</b><small>Taxa de quem criar conta daqui para a frente</small></span>
        <FeeForm action={updateDefaultFeeAction} bps={s.defaultFeeBps} fixedCents={s.defaultFixedFeeCents} name="contas novas" />
      </div>
      <form method="get" className="hub-find"><input type="search" name="q" defaultValue={q} placeholder="Buscar loja ou e-mail" aria-label="Buscar loja ou e-mail" maxLength={80} /><button className="btn btn-sm" type="submit">Buscar</button></form>
      {rows.length ? (
        <div className="table-wrap">
          <table className="hub-table hub-fees">
            <thead><tr><th>Seller</th><th>Taxa do Pix</th><th className="right">Vendeu em 30 dias</th><th className="right">Rendeu para a Athenys</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td><Link href={`${HUB}/sellers/${r.id}`}><b>{r.brand_name}</b></Link><small>{r.email}</small></td>
                  <td><FeeForm action={updateFeesAction} id={r.id} bps={r.fee_bps} fixedCents={r.fixed_fee_cents} name={r.brand_name} /></td>
                  <td className="right" data-l="Vendeu em 30 dias">{formatBRL(Number(r.sold))}</td>
                  <td className="right" data-l="Rendeu para a Athenys">{formatBRL(Number(r.fees))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <Empty>{q ? 'Nenhum seller encontrado.' : 'Nenhum seller ainda.'}</Empty>}
      <p className="small">Saque: taxa de {formatBRL(WITHDRAWAL_FEE_CENTS)} por pedido, com mínimo de {formatBRL(WITHDRAWAL_MIN_CENTS)}. Cobranças já criadas ficam com a taxa de quando nasceram.</p>
    </>
  );
}
