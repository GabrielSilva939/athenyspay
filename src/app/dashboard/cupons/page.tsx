import { requireMerchant } from '@/lib/auth';
import { listCoupons } from '@/lib/domain/growth';
import { createCouponAction, toggleCouponAction } from '../growth-actions';
import { Empty, Flash, PageHead } from '@/components/ui';
import { formatBRL, formatDateTime } from '@/lib/util';
import { canOperate } from '@/lib/domain/users';

export const dynamic = 'force-dynamic';

export default async function CuponsPage({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const { merchant } = await requireMerchant();
  const sp = await searchParams;
  const coupons = await listCoupons(merchant.id);
  const now = Date.now();

  return (
    <>
      <PageHead title="Cupons" description="Descontos aplicados no checkout dos seus links. O valor final é calculado no servidor." />
      <Flash ok={sp.ok} erro={sp.erro} />

      <div className="grid grid-2">
        <div className="card">
          <h2>Novo cupom</h2>
          <form action={createCouponAction} className="stack">
            <label>
              Código
              <input name="code" required minLength={3} maxLength={30} placeholder="BEMVINDO10" style={{ textTransform: 'uppercase' }} />
            </label>
            <div className="form-row">
              <label>
                Tipo
                <select name="kind" defaultValue="percent">
                  <option value="percent">Percentual (%)</option>
                  <option value="amount">Valor fixo (R$)</option>
                </select>
              </label>
              <label>
                Valor
                <input name="value" required inputMode="decimal" placeholder="10 ou 25,00" />
              </label>
            </div>
            <div className="form-row">
              <label>
                Limite de usos (opcional)
                <input name="maxUses" inputMode="numeric" placeholder="100" />
              </label>
              <label>
                Válido até (opcional)
                <input name="expiresAt" type="date" />
              </label>
            </div>
            <button className="btn-primary" type="submit" disabled={!canOperate(merchant)}>
              Criar cupom
            </button>
            {!canOperate(merchant) ? <p className="small">Disponível após a aprovação do cadastro.</p> : null}
          </form>
        </div>

        <div className="card">
          <h2>Seus cupons</h2>
          {coupons.length === 0 ? (
            <Empty>Nenhum cupom criado ainda.</Empty>
          ) : (
            coupons.map((c) => {
              const expired = c.expires_at ? new Date(c.expires_at).getTime() < now : false;
              const exhausted = c.max_uses !== null && c.uses >= c.max_uses;
              const status = !c.active ? 'Desativado' : expired ? 'Expirado' : exhausted ? 'Esgotado' : 'Ativo';
              const value = c.percent_off !== null ? `${c.percent_off}%` : formatBRL(c.amount_off_cents ?? 0);
              return (
                <div className="list-item" key={c.id}>
                  <div style={{ minWidth: 0 }}>
                    <strong className="mono">{c.code}</strong> <span className="badge">{value} off</span>
                    <div className="small muted">
                      {c.uses} uso(s){c.max_uses !== null ? ` de ${c.max_uses}` : ''}
                      {c.expires_at ? ` · até ${formatDateTime(c.expires_at)}` : ''}
                    </div>
                  </div>
                  <div className="row">
                    <span className={`badge ${status === 'Ativo' ? 'badge-success' : ''}`}>{status}</span>
                    <form action={toggleCouponAction}>
                      <input type="hidden" name="id" value={c.id} />
                      <input type="hidden" name="active" value={c.active ? '0' : '1'} />
                      <button className="btn-sm" type="submit">{c.active ? 'Desativar' : 'Ativar'}</button>
                    </form>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </>
  );
}
