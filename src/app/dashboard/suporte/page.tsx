import { SupportPicker } from '@/components/support-picker';
import { PageHead } from '@/components/ui';
import { requireMerchant } from '@/lib/auth';
import { SUPPORT_TOPICS } from '@/lib/support';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Suporte' };

export default async function SupportPage({ searchParams }: { searchParams: Promise<{ assunto?: string }> }) {
  const [{ merchant, user }, sp] = await Promise.all([requireMerchant(), searchParams]);
  const topic = SUPPORT_TOPICS.find((t) => t.id === sp.assunto) ?? SUPPORT_TOPICS[0];

  return (
    <>
      <PageHead title="Suporte" description="Escolha o assunto e fale com a equipe da Athenys pelo WhatsApp." />
      <SupportPicker initial={topic.id} store={merchant.brand_name} email={user.email} />
    </>
  );
}
