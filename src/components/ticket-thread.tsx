import { SubmitButton } from './client-ui';
import { formatDateTime } from '@/lib/util';

type Message = { id: string; author: 'merchant' | 'admin'; body: string; created_at: string; author_name: string | null };

/** Conversa de suporte com o campo de resposta. `me` é o lado de quem está lendo. */
export function TicketThread({ messages, me, action, ticketId }: { messages: Message[]; me: 'merchant' | 'admin'; action: (fd: FormData) => Promise<void>; ticketId: string }) {
  return (
    <div className="tk">
      <ol>
        {messages.map((m) => (
          <li key={m.id} className={m.author === me ? 'me' : ''}>
            <p>{m.body}</p>
            <small>{m.author === 'admin' ? (me === 'admin' ? m.author_name ?? 'Equipe' : 'Equipe Athenys') : me === 'merchant' ? 'Você' : m.author_name ?? 'Seller'} · {formatDateTime(m.created_at).slice(0, 17)}</small>
          </li>
        ))}
      </ol>
      {/* A chave muda a cada mensagem nova: o campo volta vazio depois de enviar. */}
      <form action={action} key={messages.length}>
        <input type="hidden" name="id" value={ticketId} />
        <textarea name="body" required minLength={2} maxLength={2000} rows={3} placeholder="Escreva a mensagem" aria-label="Mensagem" />
        <SubmitButton pendingLabel="Enviando…">Enviar</SubmitButton>
      </form>
    </div>
  );
}
