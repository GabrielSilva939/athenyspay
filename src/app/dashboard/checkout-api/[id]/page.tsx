import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ConfirmSubmit } from '@/components/confirm-submit';
import { StoreForm } from '@/components/lojas/store-form';
import { StoreKeys } from '@/components/lojas/store-keys';
import { StoreState } from '@/components/lojas/store-state';
import { requireMerchant } from '@/lib/auth';
import { brandOf, getStore, listStoreKeys } from '@/lib/domain/stores';
import { appUrl, formatDateTime } from '@/lib/util';
import { archiveStoreAction, createStoreKeyAction, revokeStoreKeyAction, sampleCheckoutAction, saveStoreAction } from '../actions';

export const dynamic = 'force-dynamic';

export default async function StorePage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, { merchant }] = await Promise.all([params, requireMerchant()]);
  const [store, keys] = await Promise.all([getStore(merchant.id, id), listStoreKeys(merchant.id, id)]);
  if (!store) notFound();
  const account = brandOf(merchant, { name: store.name, color: null, logo_url: null });
  return (
    <>
      <Link className="ed-back" href="/dashboard/checkout-api">← Lojas conectadas</Link>
      <header className="st-head">
        <h1>{store.name}</h1>
        <StoreState store={{ ...store, keys: keys.length }} full />
      </header>
      <StoreForm
        store={{ id: store.id, name: store.name, color: store.color, logo: store.logo, mode: store.mode, ask: store.ask, returnUrl: store.returnUrl ?? '', postbackUrl: store.postbackUrl ?? '' }}
        accountColor={account.color ?? '#D9A84E'}
        accountLogo={account.logo}
        base={`${appUrl()}/api/v1`}
        save={saveStoreAction.bind(null, store.id)}
        sample={sampleCheckoutAction.bind(null, store.id)}
        keys={
          <StoreKeys
            keys={keys.map((k) => ({ id: k.id, prefix: k.prefix, text: k.lastUsedAt ? `Usada por último em ${formatDateTime(k.lastUsedAt).slice(0, -3)}` : `Criada em ${formatDateTime(k.createdAt).slice(0, 10)}, ainda sem uso` }))}
            create={createStoreKeyAction.bind(null, store.id)}
            revoke={revokeStoreKeyAction.bind(null, store.id)}
          />
        }
      />
      <footer className="st-off">
        <p><b>Desconectar esta loja</b><br /><span className="muted">As chaves param de funcionar na hora. As vendas continuam no seu histórico.</span></p>
        <ConfirmSubmit action={archiveStoreAction} fields={{ id: store.id }} label="Desconectar" question={`Desconectar ${store.name}? O site dela para de gerar Pix agora.`} confirm="Sim, desconectar" pendingLabel="Desconectando…" />
      </footer>
    </>
  );
}
