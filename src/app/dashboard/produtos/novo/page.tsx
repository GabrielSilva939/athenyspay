import { requireMerchant } from '@/lib/auth';
import { ProductWizard } from '@/components/produto/product-wizard';
import { CATEGORIES } from '@/lib/domain/product-shell';
import { Flash } from '@/components/ui';
import { createProductWizardAction } from '../shell-actions';
import { canOperate } from '@/lib/domain/users';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Adicionar produto' };

export default async function NewProductPage({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const { merchant, user } = await requireMerchant();
  const sp = await searchParams;
  return (
    <>
      <Flash erro={sp.erro} />
      {!canOperate(merchant) ? <div className="alert-error">Você poderá criar produtos depois que o cadastro for aprovado.</div> : null}
      <ProductWizard action={createProductWizardAction} categories={CATEGORIES} supportEmail={user.email} disabled={!canOperate(merchant)} />
    </>
  );
}
