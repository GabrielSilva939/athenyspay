'use client';

import { useState } from 'react';
import { niceTop, smoothPath } from '@/lib/curve';
import type { BoardSeries, Metric } from '@/lib/domain/hub-board';
import { Seg } from './seg';

const brl = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const axis = (c: number) => `R$ ${(c / 100).toLocaleString('pt-BR', { notation: c >= 1_000_000 ? 'compact' : 'standard', maximumFractionDigits: 1 })}`;
const n = (v: number) => Number(v.toFixed(3));
const TABS: [Metric, string][] = [['sales', 'Vendas pagas'], ['gain', 'Ganho da Athenys'], ['created', 'Pix gerados']];

/** Curva grande do período, com o período anterior tracejado. Uma medida por vez, cada uma na própria escala. */
export function HubFlow({ series, than, children }: { series: BoardSeries; than: string | null; children?: React.ReactNode }) {
  const [by, setBy] = useState<Metric>('sales');
  const { points, now, before } = series;
  const last = points.reduce((a, p, i) => (p[by] === null ? a : i), 0);
  const top = niceTop(Math.max(...points.map((p) => Math.max(p[by] ?? 0, p.prev[by] ?? 0))));
  const x = (i: number) => ((i + 0.5) / points.length) * 100;
  const y = (c: number) => 100 - (c / top) * 100;
  const path = (get: (i: number) => number | null) => {
    const pts = points.map((_, i) => [x(i), get(i)] as const).filter((p): p is readonly [number, number] => p[1] !== null).map(([a, c]): [number, number] => [a, y(c)]);
    return pts.length > 1 ? smoothPath(pts) : '';
  };
  const line = path((i) => points[i][by]);
  const old = before && before[by] ? path((i) => points[i].prev[by]) : '';
  const change = before && before[by] ? Math.round((now[by] / before[by] - 1) * 100) : null;
  const count = by === 'created' ? now.createdCount : now.salesCount;
  const step = Math.ceil(points.length / 10);
  const third = points.length / 2;
  return (
    <section className="hb-flow">
      <div className="hb-bar">
        <Seg role="group" aria-label="O que mostrar no gráfico">
          {TABS.map(([id, label]) => <button key={id} type="button" aria-pressed={by === id} onClick={() => setBy(id)}>{label}</button>)}
        </Seg>
        {children}
      </div>
      <div className="hb-sum">
        <b>{brl(now[by])}</b>
        <span>
          {by === 'gain' ? 'em taxas de Pix e de saque' : `${count.toLocaleString('pt-BR')} ${by === 'created' ? (count === 1 ? 'cobrança' : 'cobranças') : count === 1 ? 'venda' : 'vendas'}`}
          {change !== null ? <em className={change > 0 ? 'up' : change < 0 ? 'down' : ''}>{change > 0 ? '+' : change < 0 ? '−' : ''}{Math.abs(change)}% {than}</em> : null}
        </span>
        {old ? <p aria-hidden="true"><i />Este período<i className="old" />Período anterior</p> : null}
      </div>
      <div className="hb-chart">
        <div className="hb-axis" aria-hidden="true">{[1, 0.75, 0.5, 0.25, 0].map((f) => <span key={f}>{f ? axis(top * f) : '0'}</span>)}</div>
        <div className="hb-plot">
          <svg key={by} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <defs><linearGradient id="hb-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" /><stop offset="1" /></linearGradient></defs>
            {line && now[by] ? <path className="area" d={`${line}L${n(x(last))},100L${n(x(0))},100Z`} fill="url(#hb-fill)" /> : null}
            {old ? <path className="old" d={old} /> : null}
            {line ? <path className="now" d={line} /> : null}
          </svg>
          <ul>
            {points.map((p, i) => (
              <li key={p.title} tabIndex={0} className={`${i >= third ? 'r' : ''}${i === last ? ' last' : ''}${p[by] === null ? ' none' : ''}`} style={{ '--y': `${n(y(p[by] ?? 0))}%` } as React.CSSProperties}
                aria-label={p[by] === null ? `${p.title}: ainda não chegou` : `${p.title}: ${brl(p.sales ?? 0)} em ${p.salesCount} vendas pagas, ${brl(p.gain ?? 0)} para a Athenys, ${p.createdCount} Pix gerados`}>
                <i />
                {p[by] === null ? null : (
                  <div aria-hidden="true">
                    <small>{p.title}</small>
                    <b>{brl(p[by] ?? 0)}</b>
                    {by === 'sales' ? null : <span>Vendas pagas<u>{brl(p.sales ?? 0)}</u></span>}
                    {by === 'gain' ? null : <span>Athenys ganhou<u>{brl(p.gain ?? 0)}</u></span>}
                    <span>Pix pagos e gerados<u>{p.salesCount} de {p.createdCount}</u></span>
                    {p.prev[by] !== null ? <span>Período anterior<u>{brl(p.prev[by])}</u></span> : null}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
        <div className="hb-x" aria-hidden="true">{points.map((p, i) => <span key={p.title}>{(points.length - 1 - i) % step === 0 ? p.label : ''}</span>)}</div>
      </div>
    </section>
  );
}
