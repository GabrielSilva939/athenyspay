'use client';

import { useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type Ref } from 'react';
import { createPortal } from 'react-dom';
import type { PixOrder } from '@/lib/physical';
import type { MapFilm, MapInput } from './film/map';
import { brl } from './shared';

/** Os mesmos tempos estão em film/map.ts. */
const APPROVED_UNTIL = 1.9;
const SETTLED_AT = 6;
/** Quanto o aviso de aprovado espera pelo mapa, se ele ainda não ficou pronto. */
const PATIENCE_MS = 1800;

type Input = Omit<MapInput, 'photo' | 'logo'> & { photo: string | null; logo: string | null };
export type ArrivalHandle = {
  /** Monta o mapa enquanto o Pix ainda está na tela. */
  prepare: (input: Input) => void;
  /** Pagamento aprovado e, depois, a rota até a cidade do comprador. A tela fica até a pessoa escolher para onde ir. */
  play: () => void;
};

async function build(input: Input): Promise<MapFilm | null> {
  const [map, tools] = await Promise.all([import('./film/map'), import('./film/tools')]);
  const [photo, logo] = await Promise.all([tools.squarePhoto(input.photo, 384), tools.readLogo(input.logo)]);
  const film = await map.createMapFilm({ ...input, photo, logo });
  if (!film) return null;
  film.resize(window.innerWidth, window.innerHeight);
  await film.warm();
  return film;
}

/**
 * Tela do pagamento aprovado: confirma a compra e mostra o Brasil visto do alto, com a rota tracejada da cidade
 * da loja até a do comprador e o caminhão no começo dela. Termina com os botões para voltar à loja ou acompanhar
 * o pedido. Sem mapa (cidade não achada, aparelho sem 3D, menos movimento), confirma o pagamento com os mesmos botões.
 */
export function ArrivalFilm({ handle, order, storeUrl, theme }: { handle: Ref<ArrivalHandle>; order: PixOrder | null; storeUrl: string | null; theme: () => CSSProperties }) {
  const [stage, setStage] = useState<'off' | 'approved' | 'route'>('off');
  const [ended, setEnded] = useState(false);
  const [vars, setVars] = useState<CSSProperties>({});
  const box = useRef<HTMLDivElement>(null);
  const film = useRef<MapFilm | null>(null);
  const making = useRef<Promise<MapFilm | null> | null>(null);
  const stop = useRef<() => void>(() => {});
  const gone = useRef(false);

  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      stop.current();
      film.current?.dispose();
      film.current = null;
      making.current = null;
      document.documentElement.style.overflow = '';
    };
  }, []);

  function prepare(input: Input) {
    if (making.current) return;
    making.current = build(input)
      .catch(() => null)
      .then((f) => {
        if (gone.current) f?.dispose();
        else film.current = f;
        return gone.current ? null : f;
      });
  }

  async function play() {
    setVars(theme());
    setStage('approved');
    document.documentElement.style.overflow = 'hidden';
    // Espera a tela existir para receber o mapa.
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const f = await Promise.race([making.current ?? Promise.resolve(null), new Promise<null>((r) => setTimeout(r, PATIENCE_MS, null))]);
    const stageBox = box.current;
    if (!f || !stageBox || f.canvas.getContext('webgl2')?.isContextLost()) return setEnded(true);

    const fit = () => f.resize(stageBox.clientWidth, stageBox.clientHeight);
    fit();
    f.render(0);
    stageBox.prepend(f.canvas);
    f.canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, easing: 'ease-out' });
    window.addEventListener('resize', fit);

    let frame = 0;
    let t = 0;
    let last = 0;
    let slow = 0;
    let shown = 0;
    const begun = performance.now();
    stop.current = () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', fit);
    };
    const tick = (now: number) => {
      const real = last ? (now - last) / 1000 : 1 / 60;
      last = now;
      // Um quadro atrasado não faz a cena pular: ela segue de onde estava.
      t += Math.min(real, 1 / 20);
      slow = slow * 0.9 + (real > 0.026 ? 0.1 : 0);
      if (slow > 0.6) f.lighter();
      f.render(t);
      if (shown < 1 && t >= APPROVED_UNTIL) {
        shown = 1;
        setStage('route');
      }
      // Em aparelho lento os botões não esperam a cena terminar.
      if (shown < 2 && (t >= SETTLED_AT || now - begun > 10_000)) {
        shown = 2;
        setStage('route');
        setEnded(true);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  }

  useImperativeHandle(handle, () => ({ prepare, play: () => void play() }));

  if (stage === 'off' || !order) return null;
  const { from, to, delivery } = order.route;
  const name = (c: { city: string; uf: string }) => `${c.city}, ${c.uf}`;
  return createPortal(
    <div className={`fx fx-map ${stage}`} style={vars} role="dialog" aria-modal="true" aria-label="Pagamento aprovado">
      <div className="fx-stage" ref={box}><div className="fx-haze" aria-hidden="true" /></div>
      <div className="fx-ok" role="status">
        <svg viewBox="0 0 96 96" aria-hidden="true"><circle cx="48" cy="48" r="44" pathLength="1" /><path d="M29 49.500 42.500 63 68 35.500" pathLength="1" /></svg>
        <strong>Pagamento aprovado</strong>
        <span>{brl(order.amountCents)}</span>
      </div>
      <div className="fx-end">
        {stage === 'route' && to ? (
          <div className="fx-text">
            <strong>Este é o caminho do seu pedido</strong>
            <span>{from ? `De ${name(from)} até ${name(to)}` : `Entrega em ${name(to)}`}</span>
            {delivery ? <span>{delivery}</span> : null}
          </div>
        ) : null}
        {ended || stage === 'route' ? (
          <div className={`fx-go${ended ? '' : ' soon'}`}>
            <a className="first" href={`/pay/${order.id}?origem=checkout`}>Acompanhar meu pedido</a>
            {storeUrl ? <a href={storeUrl}>Voltar para a loja</a> : null}
          </div>
        ) : null}
        {stage === 'route' ? <small>Rota ilustrativa</small> : null}
      </div>
    </div>,
    document.body,
  );
}
