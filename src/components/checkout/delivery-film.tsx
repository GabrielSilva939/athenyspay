'use client';

import { useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type Ref } from 'react';
import { createPortal } from 'react-dom';
import type { Film, FilmInput } from './film/film';

const HOLD_AT = 2.75;
const DAWN_AT = 5;
const FILM_END = 5.7;
/** Tempo da foto voando da página até a caixa. */
const FLIGHT_MS = 620;

export type FilmHandle = {
  /** Monta a cena antes da hora, para começar no instante do clique. */
  prepare: (input: FilmInput) => void;
  /** Toca o filme a partir da foto do pedido. Devolve `false` se o aparelho não consegue mostrar. */
  play: (from: DOMRect | null) => Promise<boolean>;
  /** O Pix ficou pronto: o caminhão parte. Termina quando a tela clareia ou a pessoa pula. */
  leave: () => Promise<void>;
  /** Fecha a tela do filme, com ou sem Pix. */
  close: () => void;
};

type Stage = 'off' | 'packing' | 'leaving' | 'closing';

/**
 * Filme da entrega em tela cheia. O 3D só é baixado quando o comprador chega ao pagamento
 * e nunca segura a venda: sem suporte ou com falha, o checkout segue com a animação simples.
 */
export function DeliveryFilm({ handle, photo, place, theme }: { handle: Ref<FilmHandle>; photo: string | null; place: string; theme: () => CSSProperties }) {
  const [stage, setStage] = useState<Stage>('off');
  const [closedDoors, setClosedDoors] = useState(false);
  const [vars, setVars] = useState<CSSProperties>({});
  const stageBox = useRef<HTMLDivElement>(null);
  const flying = useRef<HTMLDivElement>(null);
  const dawn = useRef<HTMLDivElement>(null);
  const film = useRef<Film | null>(null);
  const making = useRef<{ key: string; promise: Promise<Film | null> } | null>(null);
  const released = useRef(false);
  const finish = useRef<() => void>(() => {});
  const frame = useRef(0);

  function drop() {
    cancelAnimationFrame(frame.current);
    film.current?.dispose();
    film.current = null;
    making.current = null;
  }
  useEffect(() => drop, []);

  function prepare(input: FilmInput) {
    const key = JSON.stringify(input);
    if (making.current?.key === key) return;
    drop();
    const promise = import('./film/film')
      .then((m) => m.createFilm(input))
      .then(async (f) => {
        if (making.current?.key !== key) {
          f?.dispose();
          return null;
        }
        if (f) {
          f.resize(window.innerWidth, window.innerHeight);
          await f.warm();
        }
        film.current = f;
        return f;
      })
      .catch(() => null);
    making.current = { key, promise };
  }

  async function play(from: DOMRect | null): Promise<boolean> {
    const f = await Promise.race([making.current?.promise ?? null, new Promise<null>((r) => setTimeout(r, 1200, null))]);
    if (!f) return false;
    released.current = false;
    setVars(theme());
    setStage('packing');
    setClosedDoors(false);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const box = stageBox.current;
    if (!box) return false;
    document.documentElement.style.overflow = 'hidden';
    f.resize(box.clientWidth, box.clientHeight);
    box.prepend(f.canvas);
    const to = f.photoRect();
    // Antes do zero a caixa está vazia: a foto que chega é a que vem voando da página.
    f.render(from && photo ? -1 : 0, 0);
    f.canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FLIGHT_MS * 0.7, delay: FLIGHT_MS * 0.3, fill: 'backwards', easing: 'ease-out' });
    const fly = flying.current;
    if (fly && from) {
      Object.assign(fly.style, { display: 'block', left: `${to.left}px`, top: `${to.top}px`, width: `${to.size}px`, height: `${to.size}px` });
      const side = Math.min(from.width, from.height);
      const dx = from.left + (from.width - side) / 2 - to.left;
      // Com a página rolada, a foto entra pela borda de cima.
      const dy = Math.max(from.top + (from.height - side) / 2, -side) - to.top;
      const s = side / to.size;
      await fly.animate(
        [
          { transform: `translate(${dx}px, ${dy}px) scale(${s})`, borderRadius: `${20 / s}px` },
          { transform: 'none', borderRadius: '0px' },
        ],
        { duration: FLIGHT_MS, easing: 'cubic-bezier(.5,.05,.15,1)', fill: 'both' },
      ).finished.catch(() => {});
      fly.style.display = 'none';
    }
    run(f);
    return true;
  }

  function run(f: Film) {
    let t = 0;
    let idle = 0;
    let last = 0;
    let slow = 0;
    const onResize = () => stageBox.current && f.resize(stageBox.current.clientWidth, stageBox.current.clientHeight);
    window.addEventListener('resize', onResize);
    finish.current = () => window.removeEventListener('resize', onResize);
    const tick = (now: number) => {
      const real = last ? (now - last) / 1000 : 1 / 60;
      last = now;
      // Um quadro atrasado não faz a cena pular: ela segue de onde estava.
      const dt = Math.min(real, 1 / 20);
      slow = slow * 0.9 + (real > 0.026 ? 0.1 : 0);
      if (slow > 0.6) f.lighter();
      idle += dt;
      t += dt;
      if (!released.current) t = Math.min(t, HOLD_AT);
      f.render(t, idle);
      if (released.current && t >= HOLD_AT - 0.1) setClosedDoors(true);
      if (dawn.current) dawn.current.style.opacity = String(Math.min(1, Math.max(0, (t - DAWN_AT) / (FILM_END - DAWN_AT))) ** 1.6);
      if (t >= FILM_END) return finish.current();
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  }

  function leave() {
    released.current = true;
    setStage('leaving');
    return new Promise<void>((r) => {
      const stop = finish.current;
      // Quem troca de aba volta direto para o Pix.
      const away = () => {
        if (document.hidden) end();
      };
      const end = () => {
        document.removeEventListener('visibilitychange', away);
        stop();
        r();
      };
      finish.current = end;
      document.addEventListener('visibilitychange', away);
      away();
    });
  }

  function close() {
    cancelAnimationFrame(frame.current);
    setStage('closing');
    document.documentElement.style.overflow = '';
    setTimeout(() => {
      drop();
      setStage('off');
    }, 520);
  }

  useImperativeHandle(handle, () => ({ prepare, play, leave, close }));

  if (stage === 'off') return null;
  return createPortal(
    <div className={`fx ${stage}`} style={vars} role="dialog" aria-modal="true" aria-label="Gerando o seu Pix">
      <div className="fx-stage" ref={stageBox}>
        <div className="fx-shade" aria-hidden="true" />
        <div className="fx-dawn" ref={dawn} aria-hidden="true" />
      </div>
      <div className="fx-fly" ref={flying} aria-hidden="true">{photo ? <img src={photo} alt="" /> : null}</div>
      <div className="fx-text" role="status" key={closedDoors ? 'b' : 'a'}>
        {closedDoors ? <><strong>Próxima parada: {place}</strong><span>Pague o Pix e o seu pedido segue viagem.</span></> : <><strong>Preparando o seu pedido</strong><span>Estamos gerando o seu Pix.</span></>}
      </div>
      {stage === 'leaving' ? <button type="button" className="fx-skip" onClick={() => finish.current()}>Ir direto para o Pix</button> : null}
    </div>,
    document.body,
  );
}
