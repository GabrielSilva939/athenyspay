import Link from 'next/link';
import { SupportPicker } from '@/components/support-picker';
import { TicketThread } from '@/components/ticket-thread';
import { Flash, PageHead } from '@/components/ui';
import { requireMerchant } from '@/lib/auth';
import { merchantTickets, readTicket, topicTitle, type TicketStatus } from '@/lib/domain/support-tickets';
import { SUPPORT_TOPICS } from '@/lib/support';
import { formatDateTime } from '@/lib/util';
import { openTicketAction, replyAction } from './actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Suporte' };

const STATUS: Record<TicketStatus, [string, string]> = { open: ['badge-warn', 'Enviada'], answered: ['badge-success', 'Respondida'], closed: ['', 'Resolvida'] };

export default async function SupportPage({ searchParams }: { searchParams: Promise<{ assunto?: string; conversa?: string; erro?: string }> }) {
  const [{ merchant, user }, sp] = await Promise.all([requireMerchant(), searchParams]);
  const topic = SUPPORT_TOPICS.find((t) => t.id === sp.assunto) ?? SUPPORT_TOPICS[0];
  const [open, tickets] = await Promise.all([sp.conversa ? readTicket(sp.conversa, merchant.id) : null, merchantTickets(merchant.id)]);

  if (open) {
    return (
      <>
        <PageHead title={topicTitle(open.ticket.topic)} description="A resposta aparece aqui e no seu celular, se os avisos estiverem ligados." actions={<Link className="btn btn-sm" href="/dashboard/suporte">Voltar</Link>} />
        <Flash erro={sp.erro} />
        <TicketThread messages={open.messages} me="merchant" action={replyAction} ticketId={open.ticket.id} />
      </>
    );
  }
  return (
    <>
      <PageHead title="Suporte" description="Escolha o assunto e fale com a equipe da Athenys." />
      <Flash erro={sp.erro} />
      <SupportPicker initial={topic.id} store={merchant.brand_name} email={user.email} action={openTicketAction} />
      {tickets.length ? (
        <section className="sup-list">
          <h2>Suas conversas</h2>
          {tickets.map((t) => (
            <Link key={t.id} href={`/dashboard/suporte?conversa=${t.id}`}>
              <span><b>{topicTitle(t.topic)}</b><small>{t.last_body}</small></span>
              <time>{formatDateTime(t.updated_at).slice(0, 17)}</time>
              <i className={`badge ${STATUS[t.status][0]}`}>{STATUS[t.status][1]}</i>
            </Link>
          ))}
        </section>
      ) : null}
    </>
  );
}
