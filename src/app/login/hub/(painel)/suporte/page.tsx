import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';
import { HUB } from '@/lib/domain/hub';
import { adminTickets, readTicket, topicTitle } from '@/lib/domain/support-tickets';
import { SubmitButton } from '@/components/client-ui';
import { Seg } from '@/components/seg';
import { TicketThread } from '@/components/ticket-thread';
import { Empty, Flash, PageHead } from '@/components/ui';
import { formatDateTime } from '@/lib/util';
import { closeTicketAction, replyTicketAction } from '../../actions';

export const dynamic = 'force-dynamic';

export default async function HubSupport({ searchParams }: { searchParams: Promise<{ id?: string; ver?: string; ok?: string; erro?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const open = sp.id ? await readTicket(sp.id) : null;
  const view = sp.ver === 'resolvidos' || (!sp.ver && open?.ticket.status === 'closed') ? 'resolvidos' : 'abertos';
  const list = await adminTickets(view);
  const store = open && list.find((t) => t.id === open.ticket.id);
  return (
    <>
      <PageHead title="Suporte" description="Mensagens que os sellers mandam pelo painel deles." />
      <Flash ok={sp.ok} erro={sp.erro} />
      <div className="hub-tools"><Seg as="nav" aria-label="Situação">{(['abertos', 'resolvidos'] as const).map((v) => <Link key={v} href={`${HUB}/suporte?ver=${v}`} className={v === view ? 'on' : ''}>{v === 'abertos' ? 'Abertos' : 'Resolvidos'}</Link>)}</Seg></div>
      <div className={`hub-sup${open ? ' open' : ''}`}>
        <nav aria-label="Conversas">
          {list.length ? list.map((t) => (
            <Link key={t.id} href={`${HUB}/suporte?ver=${view}&id=${t.id}`} className={t.id === open?.ticket.id ? 'on' : ''} data-wait={t.status === 'open' ? '' : undefined}>
              <b>{t.brand_name}</b><time>{formatDateTime(t.updated_at).slice(0, 17)}</time>
              <small>{topicTitle(t.topic)} · {t.last_body}</small>
            </Link>
          )) : <Empty>{view === 'abertos' ? 'Nenhuma mensagem em aberto.' : 'Nenhuma conversa resolvida.'}</Empty>}
        </nav>
        {open ? (
          <section>
            <div className="spread">
              <h2>{topicTitle(open.ticket.topic)}{store ? <> · <Link href={`${HUB}/sellers/${open.ticket.merchant_id}`}>{store.brand_name}</Link></> : null}</h2>
              <form action={closeTicketAction}>
                <input type="hidden" name="id" value={open.ticket.id} /><input type="hidden" name="closed" value={open.ticket.status === 'closed' ? '0' : '1'} />
                <SubmitButton className="btn-sm" pendingLabel="Salvando…">{open.ticket.status === 'closed' ? 'Reabrir' : 'Marcar como resolvida'}</SubmitButton>
              </form>
            </div>
            <TicketThread messages={open.messages} me="admin" action={replyTicketAction} ticketId={open.ticket.id} />
          </section>
        ) : <p className="hub-pick">{list.length ? 'Escolha uma conversa ao lado.' : 'Quando um seller escrever, a conversa aparece aqui.'}</p>}
      </div>
    </>
  );
}
