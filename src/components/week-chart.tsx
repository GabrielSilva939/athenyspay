import type { WeekDay } from '@/lib/domain/payments';
import { formatBRL } from '@/lib/util';

/** Topo do eixo em número redondo (1, 2, 4, 5 ou 10 vezes a potência de dez), sempre acima do maior valor. */
export function niceTop(cents: number): number {
  if (cents <= 0) return 10_000;
  const power = 10 ** Math.floor(Math.log10(cents));
  return ([1, 2, 4, 5, 10].find((m) => m * power >= cents) ?? 10) * power;
}

const n = (v: number) => Number(v.toFixed(3));

/** Curva suave que passa por todos os pontos sem inventar pico nem descer abaixo de zero (Fritsch-Carlson). */
export function smoothPath(points: [number, number][]): string {
  const slope = points.slice(1).map(([x, y], i) => (y - points[i][1]) / (x - points[i][0]));
  const tangent = points.map((_, i) => {
    const [a, b] = [slope[i - 1], slope[i]];
    if (a === undefined) return b;
    if (b === undefined) return a;
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return points
    .map(([x, y], i) => {
      if (i === 0) return `M${n(x)},${n(y)}`;
      const [px, py] = points[i - 1];
      const third = (x - px) / 3;
      return `C${n(px + third)},${n(py + tangent[i - 1] * third)} ${n(x - third)},${n(y - tangent[i] * third)} ${n(x)},${n(y)}`;
    })
    .join('');
}

const axis = (cents: number) => (cents / 100).toLocaleString('pt-BR', { notation: cents >= 1_000_000 ? 'compact' : 'standard', maximumFractionDigits: cents < 1000 ? 2 : 1 });
const sales = (count: number) => `${count} ${count === 1 ? 'venda' : 'vendas'}`;

/** Vendas dos últimos 7 dias comparadas com os 7 anteriores. Só HTML e CSS: o detalhe do dia abre no mouse, no toque e no teclado. */
export function WeekChart({ days }: { days: WeekDay[] }) {
  const total = days.reduce((s, d) => s + d.cents, 0);
  const before = days.reduce((s, d) => s + d.prevCents, 0);
  const count = days.reduce((s, d) => s + d.count, 0);
  const top = niceTop(Math.max(...days.map((d) => Math.max(d.cents, d.prevCents))));
  const x = (i: number) => ((i + 0.5) / days.length) * 100;
  const y = (cents: number) => 100 - (cents / top) * 100;
  const line = smoothPath(days.map((d, i) => [x(i), y(d.cents)]));
  const change = before ? Math.round(((total - before) / before) * 100) : null;
  const best = days.reduce((a, d) => (d.cents > a.cents ? d : a));

  return (
    <div className="wk">
      <div className="wk-head">
        <div>
          <h2>Vendas dos últimos 7 dias</h2>
          <div className="wk-total">{formatBRL(total)}</div>
          <p>
            {change === null ? null : <b className={change > 0 ? 'up' : change < 0 ? 'down' : ''}>{change > 0 ? '↑' : change < 0 ? '↓' : ''} {Math.abs(change)}%</b>}
            {change === null ? (total ? 'Sem vendas nos 7 dias anteriores' : 'A curva aparece na primeira venda paga') : 'em relação aos 7 dias anteriores'}
          </p>
        </div>
        {before ? <div className="wk-key"><span>Últimos 7 dias</span><span className="prev">7 dias antes</span></div> : null}
      </div>

      <div className="wk-chart">
        <div className="wk-axis" aria-hidden>{[top, top / 2, 0].map((v) => <span key={v}>{v ? `R$ ${axis(v)}` : '0'}</span>)}</div>
        <div className="wk-plot">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
            <defs>
              <linearGradient id="wk-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" /><stop offset="1" /></linearGradient>
            </defs>
            {total ? <path className="area" d={`${line}L${n(x(days.length - 1))},100L${n(x(0))},100Z`} fill="url(#wk-fill)" /> : null}
            {before ? <path className="prev" d={smoothPath(days.map((d, i) => [x(i), y(d.prevCents)]))} /> : null}
            <path className={total ? 'now' : 'now none'} d={line} />
          </svg>
          <ul>
            {days.map((d, i) => (
              <li key={d.day} tabIndex={0} aria-label={`${d.weekday}, ${d.label}: ${formatBRL(d.cents)}, ${sales(d.count)}`} style={{ '--y': `${n(y(d.cents))}%` } as React.CSSProperties} className={i === days.length - 1 ? 'today' : undefined}>
                <i />
                <div className="wk-tip" aria-hidden>
                  <small>{i === days.length - 1 ? 'Hoje' : d.weekday}, {d.label}</small>
                  <b>{formatBRL(d.cents)}</b>
                  <small>{sales(d.count)}</small>
                  {before ? <small>7 dias antes: {formatBRL(d.prevCents)}</small> : null}
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="wk-days" aria-hidden>
          {days.map((d, i) => <span key={d.day}><b>{i === days.length - 1 ? 'hoje' : d.weekday.slice(0, 3)}</b>{d.label}</span>)}
        </div>
      </div>

      <dl className="wk-facts">
        <div><dt>Melhor dia</dt><dd>{total ? formatBRL(best.cents) : 'Sem vendas'}</dd>{total ? <small>{best.weekday}, {best.label}</small> : null}</div>
        <div><dt>Média por dia</dt><dd>{formatBRL(Math.round(total / days.length))}</dd></div>
        <div><dt>Ticket médio</dt><dd>{formatBRL(count ? Math.round(total / count) : 0)}</dd>{count ? <small>{sales(count)}</small> : null}</div>
      </dl>
    </div>
  );
}
