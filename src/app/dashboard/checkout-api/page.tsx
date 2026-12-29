import { CheckoutApiForm } from '@/components/checkout-api-form';
import { PageHead } from '@/components/ui';
import { requireMerchant } from '@/lib/auth';
import { getCheckoutApiSettings } from '@/lib/domain/checkout-api';
import { appUrl } from '@/lib/util';
import { createCheckoutKeyAction, saveCheckoutApiAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function CheckoutApiPage() {
  const { merchant } = await requireMerchant();
  const settings = await getCheckoutApiSettings(merchant.id);
  return (
    <>
      <PageHead title="Checkout na sua loja" description="Para loja com código próprio. Ela envia o pedido pela API e o comprador só responde o que ainda falta." />
      <CheckoutApiForm ask={settings.ask} returnUrl={settings.returnUrl ?? ''} base={`${appUrl()}/api/v1`} save={saveCheckoutApiAction} createKey={createCheckoutKeyAction} />
    </>
  );
}
