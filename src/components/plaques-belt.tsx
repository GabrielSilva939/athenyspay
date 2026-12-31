'use client';

import { useEffect, useState } from 'react';
import { nextPlaque, PLAQUES } from '@/lib/plaques';

const brl = (cents: number) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });

/**
 * Esteira das placas de conquista: uma placa em destaque com os detalhes,
 * trocando sozinha a cada poucos segundos, e a fila das seis correndo ao lado.
 */
export function PlaquesBelt({ paidCents }: { paidCents: number }) {
  const [i, setI] = useState(() => nextPlaque(paidCents));
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = window.setInterval(() => setI((n) => (n + 1) % PLAQUES.length), 4500);
    return () => window.clearInterval(t);
  }, [paused]);

  const p = PLAQUES[i];
  const reached = paidCents >= p.goalCents;
  const pct = Math.min(100, (paidCents / p.goalCents) * 100);
  const queue = [...PLAQUES, ...PLAQUES];

  return (
    <section
      className="plq"
      aria-label="Placas de conquista"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <figure className="plq-feature" key={p.name}>
        <img src={p.img} width={600} height={840} alt={`Placa ${p.name}, ${p.goal} em faturamento`} />
      </figure>

      <div className="plq-info" key={`${p.name}-info`}>
        <div className="plq-eyebrow">Conquistas Athenys · Nível {p.roman} de VI</div>
        <div className="plq-name">{p.name}<span>{p.title}</span></div>
        <div className="plq-progress">
          <div className="plq-bar"><span style={{ width: `${pct}%` }} /></div>
          <small>{reached ? 'Placa conquistada' : `Faltam ${brl(p.goalCents - paidCents)} para esta placa`}</small>
        </div>
      </div>

      <dl className="plq-specs">
        <div><dt>Meta</dt><dd>{p.goal}</dd></div>
        <div><dt>Acabamento</dt><dd>{p.finish}</dd></div>
        <div><dt>Tamanho</dt><dd>{p.size}</dd></div>
      </dl>

      <div className="plq-queue" aria-label="Escolher placa">
        <div className="plq-track">
          {queue.map((q, n) => (
            <button
              key={`${q.name}-${n}`}
              type="button"
              className={`plq-thumb${q.name === p.name ? ' is-on' : ''}`}
              onClick={() => setI(n % PLAQUES.length)}
              aria-label={`Ver placa ${q.name}`}
              tabIndex={n < PLAQUES.length ? 0 : -1}
              aria-hidden={n >= PLAQUES.length}
            >
              <img src={q.img} width={600} height={840} alt="" loading="lazy" />
              <span>{q.roman}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
