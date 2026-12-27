'use client';

import { useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type Ref } from 'react';
import { createPortal } from 'react-dom';
import type { MapFilm, MapInput } from './film/map';

/** Os mesmos tempos estão em film/map.ts. */
const APPROVED_UNTIL = 1.9;
const MAP_END = 9;
/** Quanto o aviso de aprovado espera pelo mapa, se ele ainda não ficou pronto. */
const PATIENCE_MS = 1800;
const LIMIT_MS = 14_000;

type Input = Omit<MapInput, 'photo' | 'spot'> & { zip: string; street: string; photo: string | null };
export type ArrivalHandle = {
  /** Baixa as ruas do CEP e monta o mapa enquanto o Pix ainda está na tela. */
  prepare: (input: Input) => void;
  /** Pagamento aprovado e, depois, a rota até o CEP. Termina sozinho ou quando a pessoa pula. */
  play: () => Promise<void>;
};

async function build(input: Input): Promise<MapFilm | null> {
  const [geo, at] = await Promise.all([
    import('./film/geo'),
    fetch(`/api/public/cep/${input.zip}`).then((r) => (r.ok ? (r.json() as Promise<{ lat: number; lng: number; exact: boolean }>) : null)),
  ]);
  if (!at) return null;
  const [place, map, tools] = await Promise.all([geo.loadPlace(at.lat, at.lng, input.street), import('./film/map'), import('./film/tools')]);
  // Sem a rua certa, melhor não mostrar o mapa do que apontar para o lugar errado.
  if (!place || !(at.exact || place.named)) return null;
  const film = await map.createMapFilm({ ...input, photo: await tools.squarePhoto(input.photo, 384), spot: place });
  if (!film) return null;
  film.resize(window.innerWidth, window.innerHeight);
  await film.warm();
  return film;
}

/**
 * Tela do pagamento aprovado: confirma a compra e mostra, em um mapa 3D do bairro, a rota até o CEP
 * com o caminhão da loja no começo do caminho. Sem mapa (CEP não achado, aparelho sem 3D, falha de rede),
 * só confirma o pagamento e segue para a página do pedido.
 */
export function ArrivalFilm({ handle, amount, zip, delivery, theme }: { handle: Ref<ArrivalHandle>; amount: string; zip: string; delivery: string; theme: () => CSSProperties }) {
  const [stage, setStage] = useState<'off' | 'approved' | 'route'>('off');
  const [vars, setVars] = useState<CSSProperties>({});
  const box = useRef<HTMLDivElement>(null);
  const film = useRef<MapFilm | null>(null);
  const making = useRef<Promise<MapFilm | null> | null>(null);
  const frame = useRef(0);
  const finish = useRef<() => void>(() => {});
  const gone = useRef(false);

  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      cancelAnimationFrame(frame.current);
      film.current?.dispose();
      film.current = null;
      making.current = null;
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
    const started = performance.now();
    // Espera a tela existir para receber o mapa.
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const f = await Promise.race([making.current ?? Promise.resolve(null), new Promise<null>((r) => setTimeout(r, PATIENCE_MS, null))]);
    const lost = f?.canvas.getContext('webgl2')?.isContextLost();
    if (!f || lost || !box.current) {
      // Tempo de ler a confirmação antes de abrir o pedido.
      await new Promise((r) => setTimeout(r, Math.max(0, 2200 - (performance.now() - started))));
      return;
    }
    const stageBox = box.current;
    f.resize(stageBox.clientWidth, stageBox.clientHeight);
    f.render(0);
    stageBox.prepend(f.canvas);
    f.canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, easing: 'ease-out' });
    await new Promise<void>((done) => {
      let t = 0;
      let last = 0;
      let slow = 0;
      const begun = performance.now();
      let moving = false;
      const onResize = () => f.resize(stageBox.clientWidth, stageBox.clientHeight);
      window.addEventListener('resize', onResize);
      finish.current = () => {
        cancelAnimationFrame(frame.current);
        window.removeEventListener('resize', onResize);
        done();
      };
      const tick = (now: number) => {
        const real = last ? (now - last) / 1000 : 1 / 60;
        last = now;
        // Um quadro atrasado não faz a cena pular: ela segue de onde estava.
        t += Math.min(real, 1 / 20);
        slow = slow * 0.9 + (real > 0.026 ? 0.1 : 0);
        if (slow > 0.6) f.lighter();
        f.render(t);
        if (!moving && t >= APPROVED_UNTIL) {
          moving = true;
          setStage('route');
        }
        // Aparelho lento não prende ninguém aqui: passou do limite, segue para o pedido.
        if (t >= MAP_END || now - begun > LIMIT_MS) return finish.current();
        frame.current = requestAnimationFrame(tick);
      };
      frame.current = requestAnimationFrame(tick);
    });
  }

  useImperativeHandle(handle, () => ({ prepare, play }));

  if (stage === 'off') return null;
  return createPortal(
    <div className={`fx fx-map ${stage}`} style={vars} role="dialog" aria-modal="true" aria-label="Pagamento aprovado">
      <div className="fx-stage" ref={box}><div className="fx-haze" aria-hidden="true" /></div>
      <div className="fx-ok" role="status">
        <svg viewBox="0 0 96 96" aria-hidden="true"><circle cx="48" cy="48" r="44" pathLength="1" /><path d="M29 49.500 42.500 63 68 35.500" pathLength="1" /></svg>
        <strong>Pagamento aprovado</strong>
        <span>{amount}</span>
      </div>
      {stage === 'route' ? (
        <>
          <div className="fx-text">
            <strong>Este é o caminho até você</strong>
            <span>{[`CEP ${zip}`, delivery].filter(Boolean).join(' · ')}</span>
          </div>
          <button type="button" className="fx-skip" onClick={() => finish.current()}>Ver meu pedido</button>
          <small className="fx-credit">Rota ilustrativa · © OpenMapTiles © OpenStreetMap</small>
        </>
      ) : null}
    </div>,
    document.body,
  );
}
