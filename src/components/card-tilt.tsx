'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/** Inclinação máxima, em graus, na borda de um card pequeno. Card grande inclina menos, para andar a mesma distância na tela. */
const MAX_DEG = 7;

/** Os cards de dentro se inclinam na direção do mouse, com uma luz que o acompanha. No toque e com "reduzir movimento" ficam parados. */
export function CardTilt({ className, children }: { className: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let card: HTMLElement | null = null;
    // Medido só na entrada: medir o card já inclinado faria ele tremer.
    let box = { left: 0, top: 0, width: 1, height: 1 };
    let frame = 0;

    const drop = () => {
      cancelAnimationFrame(frame);
      card?.removeAttribute('data-tilt');
      card = null;
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const next = (e.target as Element).closest<HTMLElement>('.grid > .card');
      if (next !== card) {
        drop();
        if (!next) return;
        card = next;
        const r = next.getBoundingClientRect();
        box = { left: r.left + scrollX, top: r.top + scrollY, width: r.width, height: r.height };
      }
      if (!card) return;
      const el = card;
      const x = Math.min(1, Math.max(0, (e.pageX - box.left) / box.width));
      const y = Math.min(1, Math.max(0, (e.pageY - box.top) / box.height));
      const [byWidth, byHeight] = [MAX_DEG * Math.min(1, 280 / box.width), MAX_DEG * Math.min(1, 160 / box.height)];
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        el.style.setProperty('--ry', `${((x - 0.5) * 2 * byWidth).toFixed(2)}deg`);
        el.style.setProperty('--rx', `${((0.5 - y) * 2 * byHeight).toFixed(2)}deg`);
        el.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
        el.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
        el.setAttribute('data-tilt', '');
      });
    };
    root.addEventListener('pointermove', move);
    root.addEventListener('pointerleave', drop);
    return () => {
      drop();
      root.removeEventListener('pointermove', move);
      root.removeEventListener('pointerleave', drop);
    };
  }, []);

  return <div ref={ref} className={className}>{children}</div>;
}
