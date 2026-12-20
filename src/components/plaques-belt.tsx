'use client';

import { useEffect, useState } from 'react';

type Plaque = {
  roman: string;
  name: string;
  title: string;
  goalCents: number;
  goal: string;
  finish: string;
  size: string;
  img: string;
};

const PLAQUES: Plaque[] = [
  { roman: 'I', name: 'Hermes', title: 'Mensageiro do comércio', goalCents: 1_000_000, goal: 'R$ 10 mil', finish: 'Moldura em bronze', size: '30 × 42 cm', img: '/img/placas/p1.webp' },
  { roman: 'II', name: 'Apolo', title: 'Senhor da luz', goalCents: 10_000_000, goal: 'R$ 100 mil', finish: 'Moldura em prata', size: '30 × 42 cm', img: '/img/placas/p2.webp' },
  { roman: 'III', name: 'Atena', title: 'Deusa da estratégia', goalCents: 50_000_000, goal: 'R$ 500 mil', finish: 'Moldura em ouro', size: '40 × 56 cm', img: '/img/placas/p3.webp' },
  { roman: 'IV', name: 'Poseidon', title: 'Senhor dos mares', goalCents: 100_000_000, goal: 'R$ 1 milhão', finish: 'Ônix e ouro', size: '40 × 56 cm', img: '/img/placas/p4.webp' },
  { roman: 'V', name: 'Hades', title: 'Guardião das riquezas', goalCents: 500_000_000, goal: 'R$ 5 milhões', finish: 'Obsidiana e ouro', size: '50 × 70 cm', img: '/img/placas/p5.webp' },
  { roman: 'VI', name: 'Zeus', title: 'Rei do Olimpo', goalCents: 1_000_000_000, goal: 'R$ 10 milhões', finish: 'Mármore e ouro', size: '50 × 70 cm', img: '/img/placas/p6.webp' },
];

const brl = (cents: number) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });

/**
 * Esteira das placas de conquista: uma placa em destaque com os detalhes,
 * trocando sozinha a cada poucos segundos, e a fila das seis correndo ao lado.
 */
export function PlaquesBelt({ paidCents }: { paidCents: number }) {
  const [i, setI] = useState(() => {
    const next = PLAQUES.findIndex((p) => paidCents < p.goalCents);
    return next === -1 ? PLAQUES.length - 1 : next;
  });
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
        <div className="plq-name">{p.name}</div>
        <div className="plq-sub">{p.title}</div>
        <dl className="plq-specs">
          <div><dt>Meta</dt><dd>{p.goal}</dd></div>
          <div><dt>Acabamento</dt><dd>{p.finish}</dd></div>
          <div><dt>Tamanho</dt><dd>{p.size}</dd></div>
        </dl>
        <div className="plq-progress">
          <div className="plq-bar"><span style={{ width: `${pct}%` }} /></div>
          <small>{reached ? 'Placa conquistada' : `Faltam ${brl(p.goalCents - paidCents)} para esta placa`}</small>
        </div>
      </div>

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
