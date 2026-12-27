import { redirect } from 'next/navigation';
import { AreaTabs } from '@/components/produto/area-tabs';
import { loadProduct } from '../load';

export const dynamic = 'force-dynamic';

export default async function AreaLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { settings, base } = await loadProduct((await params).id);
  // Sem este canal ligado não há o que montar: a escolha fica na página Entrega.
  if (settings.delivery !== 'members') redirect(`${base}/entrega`);
  return (
    <>
      <AreaTabs base={`${base}/membros`} />
      {children}
    </>
  );
}
