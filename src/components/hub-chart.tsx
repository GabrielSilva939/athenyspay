'use client';

import { useState } from 'react';
import { Seg } from './seg';

type Bucket = { key: string; label: string; count: number; cents: number; paidCount: number; paidCents: number };
const brl = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Pix gerados e, dentro de cada barra, os que foram pagos. Troca entre valor e quantidade na mesma escala. */
export function VolumeChart({ buckets }: { buckets: Bucket[] }) {
  const [by, setBy] = useState<'cents' | 'count'>('cents');
  const total = (b: Bucket) => (by === 'cents' ? b.cents : b.count);
  const paid = (b: Bucket) => (by === 'cents' ? b.paidCents : b.paidCount);
  const show = (n: number) => (by === 'cents' ? brl(n) : String(n));
  const max = Math.max(1, ...buckets.map(total));
  const step = Math.ceil(buckets.length / 8);
  const third = buckets.length / 3;
  return (
    <figure className="hub-vol">
      <figcaption>
        <span className="hub-key-2"><i />Pagos</span><span className="hub-key-2 all"><i />Pix gerados</span>
        <Seg role="group" aria-label="Mostrar por">
          <button type="button" aria-pressed={by === 'cents'} onClick={() => setBy('cents')}>Valor</button>
          <button type="button" aria-pressed={by === 'count'} onClick={() => setBy('count')}>Quantidade</button>
        </Seg>
      </figcaption>
      <div className="plot" data-max={show(max)}>
        {buckets.map((b, i) => (
          <span key={b.key} tabIndex={0} className={i < third ? 'first' : i >= buckets.length - third ? 'last' : ''} aria-label={`${b.label}: ${b.count} Pix gerados, ${brl(b.cents)}; ${b.paidCount} pagos, ${brl(b.paidCents)}`}>
            <i style={{ height: total(b) ? `max(3px, ${(total(b) / max) * 100}%)` : 0 }}><u style={{ height: total(b) ? `${(paid(b) / total(b)) * 100}%` : 0 }} /></i>
            <em aria-hidden="true">{b.label}<b>{show(paid(b))} pagos</b>de {show(total(b))} gerados</em>
          </span>
        ))}
      </div>
      <p aria-hidden="true">{buckets.map((b, i) => <span key={b.key}>{i % step === 0 ? b.label : ''}</span>)}</p>
    </figure>
  );
}
