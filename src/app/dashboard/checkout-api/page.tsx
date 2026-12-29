import Link from 'next/link';
import { NewStore } from '@/components/lojas/new-store';
import { StoreState } from '@/components/lojas/store-state';
import { StoreBrand } from '@/components/checkout/store-brand';
import { PageHead } from '@/components/ui';
import { requireMerchant } from '@/lib/auth';
import { brandOf, listStores, type StoreSummary } from '@/lib/domain/stores';
import { formatBRL } from '@/lib/util';
import { createStoreAction } from './actions';

export const dynamic = 'force-dynamic';

const GROUPS = [['customer', 'dados do comprador'], ['document', 'CPF'], ['address', 'endereço']] as const;

function how(s: StoreSummary): string {
  if (s.mode === 'pix') return 'Pix dentro do site da loja';
  const asked = GROUPS.filter(([k]) => s.ask[k]).map(([, l]) => l);
  return asked.length ? `Checkout pede ${asked.join(', ').replace(/, ([^,]*)$/, ' e $1')}` : 'Checkout só com o Pix';
}

export default async function StoresPage() {
  const { merchant } = await requireMerchant();
  const stores = await listStores(merchant.id);
  return (
    <>
      <PageHead title="Lojas conectadas" description="Cada loja tem marca, checkout e chave próprios. O dinheiro de todas cai na mesma conta." />
      <NewStore create={createStoreAction} first={!stores.length} suggestion={stores.length ? '' : merchant.brand_name} />
      {stores.length ? (
        <ul className="st-list">
          {stores.map((s) => {
            const brand = brandOf(merchant, { name: s.name, color: s.color, logo_url: s.logo });
            return (
              <li key={s.id}>
                <Link href={`/dashboard/checkout-api/${s.id}`}>
                  <span className="st-mark"><StoreBrand name={s.name} logo={brand.logo} accent={brand.color ?? '#D9A84E'} /></span>
                  <span className="st-name"><b>{s.name}</b><small>{how(s)}</small></span>
                  <StoreState store={s} />
                  <span className="st-sales"><b>{formatBRL(s.paidCents)}</b><small>{s.paidCount === 1 ? '1 venda' : `${s.paidCount} vendas`} em 30 dias</small></span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : null}
    </>
  );
}
