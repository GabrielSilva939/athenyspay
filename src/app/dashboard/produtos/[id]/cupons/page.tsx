import Link from 'next/link';
import { listCoupons } from '@/lib/domain/growth';
import { Empty } from '@/components/ui';
import { formatDateTime } from '@/lib/util';
import { loadProduct } from '../load';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Cupons' };

export default async function ProductCouponsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { merchant } = await loadProduct(id);
  const coupons = await listCoupons(merchant.id);
  return (
    <>
      <div className="spread">
        <h2 className="pd-h">Cupons</h2>
        <Link className="btn btn-primary btn-sm" href="/dashboard/cupons">Criar cupom</Link>
      </div>
      <p className="small muted">Os cupons valem para todos os produtos da loja. O campo de cupom aparece no checkout se estiver ligado em Entrega.</p>
      <div className="card">
        {coupons.length === 0 ? <Empty>Nenhum cupom ainda.</Empty> : (
          <table className="pd-table">
            <thead><tr><th>Código</th><th>Desconto</th><th>Usos</th><th>Validade</th><th>Status</th></tr></thead>
            <tbody>
              {coupons.map((c) => (
                <tr key={c.id}>
                  <td className="mono">{c.code}</td>
                  <td>{c.percent_off !== null ? `${c.percent_off}%` : `R$ ${((c.amount_off_cents ?? 0) / 100).toFixed(2).replace('.', ',')}`}</td>
                  <td data-label="Usos">{c.uses}{c.max_uses !== null ? ` / ${c.max_uses}` : ''}</td>
                  <td>{c.expires_at ? formatDateTime(c.expires_at) : 'Sem validade'}</td>
                  <td>{c.active ? <span className="badge badge-success">Ativo</span> : <span className="badge">Inativo</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
