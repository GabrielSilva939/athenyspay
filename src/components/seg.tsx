'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, type MouseEvent, type ReactNode } from 'react';

const ACTIVE = ':scope > .on, :scope > [aria-pressed="true"]';
/** Tempo máximo esperando a página do link clicado antes de a marcação voltar para a opção que está valendo. */
const WAIT_MS = 8000;
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/**
 * Alternância com uma marcação só, que desliza até a opção escolhida (a que tem a classe "on" ou aria-pressed).
 * A borda da frente chega antes da de trás, e a marcação estica no caminho. Em link, ela sai no clique, sem esperar a página.
 */
export function Seg({ as: Tag = 'div', className = '', line = false, children, ...rest }: {
  as?: 'div' | 'nav' | 'span';
  className?: string;
  /** Traço embaixo da opção, para abas de página. */
  line?: boolean;
  role?: string;
  'aria-label'?: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLElement>(null);
  const at = useRef<HTMLElement | null>(null);
  const going = useRef<{ from: HTMLElement | null; until: number } | null>(null);

  const place = useCallback((to: HTMLElement | null, animate: boolean) => {
    const el = box.current;
    if (!el) return;
    if (!to || !to.offsetWidth) { delete el.dataset.dir; at.current = null; return; }
    const pos = { '--l': to.offsetLeft, '--r': el.clientWidth - to.offsetLeft - to.offsetWidth, '--t': to.offsetTop, '--h': to.offsetHeight };
    // Nada mudou de lugar: mexer agora cortaria um deslize em andamento.
    if (el.dataset.dir && Object.entries(pos).every(([k, v]) => el.style.getPropertyValue(k) === `${v}px`)) { at.current = to; return; }
    const before = at.current?.isConnected ? at.current.offsetLeft : null;
    el.dataset.dir = !animate || before === null ? 'none' : to.offsetLeft >= before ? 'next' : 'prev';
    for (const [k, v] of Object.entries(pos)) el.style.setProperty(k, `${v}px`);
    at.current = to;
  }, []);

  useIsoLayoutEffect(() => {
    const on = box.current?.querySelector<HTMLElement>(ACTIVE) ?? null;
    const g = going.current;
    if (g && on === g.from && Date.now() < g.until) return;
    if (g) {
      going.current = null;
      box.current?.querySelector('[data-go]')?.removeAttribute('data-go');
    }
    place(on, on !== at.current);
  });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => place(at.current?.isConnected ? at.current : el.querySelector<HTMLElement>(ACTIVE), false));
    ro.observe(el);
    // Numa faixa que rola de lado (abas no celular), a opção que está valendo já aparece na tela.
    const on = el.querySelector<HTMLElement>(ACTIVE);
    if (on && el.scrollWidth > el.clientWidth) el.scrollLeft = on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2;
    return () => ro.disconnect();
  }, [place]);

  function follow(e: MouseEvent) {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = (e.target as HTMLElement).closest<HTMLElement>('a[href]');
    const el = box.current;
    if (!el || !link || link.parentElement !== el || link === at.current) return;
    el.querySelector('[data-go]')?.removeAttribute('data-go');
    going.current = { from: el.querySelector<HTMLElement>(ACTIVE), until: Date.now() + WAIT_MS };
    link.dataset.go = '';
    place(link, true);
    const g = going.current;
    setTimeout(() => {
      if (going.current !== g) return;
      going.current = null;
      link.removeAttribute('data-go');
      place(el.querySelector<HTMLElement>(ACTIVE), true);
    }, WAIT_MS);
  }

  return (
    <Tag ref={box as never} className={`${line ? 'seg-line' : 'seg'} ${className}`.trim()} onClick={follow} {...rest}>
      {children}
    </Tag>
  );
}
