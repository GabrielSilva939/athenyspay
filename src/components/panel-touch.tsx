'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { onAction, readyHref } from '@/lib/panel-cache';

const FULL = { kind: 'full' } as unknown as Parameters<ReturnType<typeof useRouter>['prefetch']>[1];

/**
 * Resposta ao toque em todo o painel: deixa pronta a página do link em que o mouse para,
 * mostra a linha fina no topo quando a troca demora e apaga o botão que está gravando.
 */
export function PanelTouch() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const line = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const button = useRef<HTMLElement | null>(null);

  const show = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      line.current?.classList.add('on');
      // Se a troca não acontecer (ação que fica na mesma página, por exemplo), a linha não fica presa.
      timer.current = setTimeout(hide, 10_000);
    }, 120);
  };
  const hide = () => {
    clearTimeout(timer.current);
    line.current?.classList.remove('on');
  };
  const free = () => {
    button.current?.removeAttribute('data-busy');
    button.current = null;
  };

  useEffect(() => { hide(); free(); }, [pathname, search]);

  useEffect(() => {
    let hover: ReturnType<typeof setTimeout> | undefined;
    const link = (e: Event) => (e.target as Element | null)?.closest?.('a') as HTMLAnchorElement | null;
    const ready = (a: HTMLAnchorElement | null) => {
      const href = a && readyHref(a, location);
      if (href) router.prefetch(href, FULL);
    };
    // Passar o mouse por cima de uma lista não busca nada: só parar no link.
    const over = (e: PointerEvent) => {
      clearTimeout(hover);
      const a = link(e);
      if (!a || e.pointerType !== 'mouse') return;
      // Chegou em uma aba: as vizinhas também ficam prontas.
      const group = a.closest('.seg, .seg-line');
      hover = setTimeout(() => (group ? [...group.querySelectorAll('a')].slice(0, 8) : [a]).forEach(ready), 60);
    };
    const down = (e: PointerEvent) => ready(link(e));
    const click = (e: MouseEvent) => {
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const a = link(e);
      if (a && readyHref(a, location)) show();
    };
    const submit = (e: SubmitEvent) => {
      const by = e.submitter;
      if (!by) return;
      free();
      button.current = by;
      by.setAttribute('data-busy', '');
      show();
      // Envio cancelado (confirmação recusada, campo com erro) não chega a sair: o botão volta.
      setTimeout(() => { if (!running && button.current === by) { free(); hide(); } }, 1500);
    };
    let running = 0;
    const off = onAction((n) => {
      running = n;
      if (!n) { free(); hide(); }
    });
    document.addEventListener('pointerover', over, { passive: true });
    document.addEventListener('pointerdown', down, { passive: true });
    document.addEventListener('click', click, true);
    document.addEventListener('submit', submit, true);
    return () => {
      clearTimeout(hover);
      clearTimeout(timer.current);
      off();
      document.removeEventListener('pointerover', over);
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('click', click, true);
      document.removeEventListener('submit', submit, true);
    };
  }, [router]);

  return <div ref={line} className="go-line" aria-hidden="true" />;
}
