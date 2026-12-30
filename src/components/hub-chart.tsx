import { formatBRL } from '@/lib/util';

/** Vendas pagas por dia, uma barra por dia. O valor aparece ao passar o mouse ou tocar. */
export function DayBars({ days }: { days: { day: string; cents: number; count: number }[] }) {
  const max = Math.max(...days.map((d) => d.cents));
  const label = (day: string) => day.split('-').reverse().slice(0, 2).join('/');
  return (
    <figure className="hub-days">
      <figcaption><span>Últimos 30 dias</span><span>{max ? `Melhor dia: ${formatBRL(max)}` : 'Sem vendas neste período'}</span></figcaption>
      <div>
        {days.map((d, i) => (
          <span key={d.day} tabIndex={0} className={i < 6 ? 'first' : i > 23 ? 'last' : ''} aria-label={`${label(d.day)}: ${formatBRL(d.cents)} em ${d.count} vendas`}>
            <i style={{ height: d.cents ? `max(3px, ${(d.cents / max) * 100}%)` : '1px' }} data-zero={d.cents ? undefined : ''} />
            <em aria-hidden="true">{label(d.day)}<b>{formatBRL(d.cents)}</b>{d.count} {d.count === 1 ? 'venda' : 'vendas'}</em>
          </span>
        ))}
      </div>
      <p><span>{label(days[0].day)}</span><span>Hoje</span></p>
    </figure>
  );
}
