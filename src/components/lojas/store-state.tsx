import type { Store } from '@/lib/domain/stores';

const when = (iso: string) => {
  const [d, now] = [new Date(iso), new Date()];
  const day = (x: Date) => x.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit' });
  const time = d.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
  return day(d) === day(now) ? `hoje às ${time}` : `${day(d)} às ${time}`;
};

/** Se o site da loja está conversando com a API: sem chave, esperando, recebendo pedidos ou com o último recusado. */
export function StoreState({ store: s, full = false }: { store: Store & { keys: number }; full?: boolean }) {
  const [tone, title, text] =
    s.lastError ? ['bad', 'Pedido recusado', full ? `${s.lastError} (${when(s.lastErrorAt!)})` : when(s.lastErrorAt!)]
    : s.lastOrderAt ? ['ok', 'Recebendo pedidos', `Último ${when(s.lastOrderAt)}`]
    : s.keys ? ['wait', 'Esperando o primeiro pedido', full ? 'A chave está pronta. Falta o site enviar um pedido.' : 'Chave pronta']
    : ['wait', 'Falta conectar', full ? 'Gere a chave e coloque o código no site.' : 'Sem chave'];
  return <span className={`st-state ${tone}`}><i aria-hidden="true" /><span><b>{title}</b><small>{text}</small></span></span>;
}
