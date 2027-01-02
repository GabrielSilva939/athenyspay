'use client';

import { useEffect, useLayoutEffect, useRef, useState, useTransition, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import type { AbTest } from '@/lib/domain/pix-ab';
import { Seg } from './seg';

type Route = {
  id: string;
  label: string;
  needsPayer: boolean;
  needsPhone: boolean;
  on: boolean;
  stats: { rate: number | null; few: boolean; own: { paid: number; total: number }; seconds: number | null };
};

const TICKS = 72;
const pct = (n: number) => (n * 100).toFixed(1).replace('.', ',').replace(',0', '');

function duration(s: number): string {
  if (s < 60) return `${Math.round(s)} s`;
  const m = Math.floor(s / 60);
  return m < 10 ? `${m} min ${String(Math.round(s % 60)).padStart(2, '0')} s` : `${m} min`;
}

/** Mostrador da conversão: cada traço vale a mesma fatia de 100%, e acende um atrás do outro até a taxa. */
export function Dial({ rate, name }: { rate: number | null; name: string }) {
  const [shown, setShown] = useState(rate);
  useEffect(() => {
    if (rate === null || matchMedia('(prefers-reduced-motion: reduce)').matches) { setShown(rate); return; }
    let frame = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, Math.max(0, t - t0) / 1100);
      setShown(rate * (1 - (1 - k) ** 3));
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [rate]);
  const lit = Math.round((shown ?? 0) * TICKS);
  return (
    <div className="aq-dial" role="img" aria-label={rate === null ? `${name}: sem vendas encerradas ainda` : `${name}: ${pct(rate)}% de conversão nos últimos 30 dias`}>
      <svg viewBox="0 0 200 200" aria-hidden="true">
        {Array.from({ length: TICKS }, (_, i) => (
          <line key={i} x1="100" y1="5" x2="100" y2="19" className={i < lit ? 'lit' : ''} transform={`rotate(${(i * 360) / TICKS} 100 100)`} />
        ))}
      </svg>
      <p>{shown === null ? <b className="none">Sem dados</b> : <b>{pct(shown)}<i>%</i></b>}<span>{shown === null ? 'ainda sem vendas' : 'de conversão'}</span></p>
    </div>
  );
}

type Result = { error: string | null };
type Swap = { id: string; saved: number; lost: number };
const FAILED = { error: 'Não foi possível salvar. Confira a internet e tente de novo.' };
const times = (n: number) => (n === 1 ? '1 vez' : `${n} vezes`);
const sales = (n: number) => (n === 1 ? '1 venda' : `${n} vendas`);

function swapText(s: Swap): string {
  const rest = s.saved ? `${s.saved === 1 ? 'a próxima salvou a venda' : `a próxima salvou ${sales(s.saved)}`}${s.lost ? ` e ${sales(s.lost)} se ${s.lost === 1 ? 'perdeu' : 'perderam'}` : ''}` : 'nenhuma outra conseguiu entrar';
  return `Recusou ${times(s.saved + s.lost)} em 24 horas: ${rest}.`;
}

/**
 * Fila das adquirentes: a primeira recebe as vendas e, se ela recusar, a próxima entra. Arrastar já salva.
 * Os detalhes de cada uma ficam fechados até o toque.
 */
export function AcquirerOrder({ routes, auto, fee, swaps, canEdit, save }: {
  routes: Route[];
  auto: boolean;
  fee: string;
  swaps: Swap[];
  canEdit: boolean;
  save: (ids: string[], auto: boolean) => Promise<Result>;
}) {
  const [list, setList] = useState(routes);
  const [smart, setSmart] = useState(auto);
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [drag, setDrag] = useState<{ from: number; to: number; dy: number; h: number } | null>(null);
  const box = useRef<HTMLOListElement>(null);
  const hold = useRef<{ y: number; mids: number[] } | null>(null);
  // O servidor devolve o que gravou: a tela acompanha, inclusive quando a ordem automática muda.
  useEffect(() => { setList(routes); setSmart(auto); }, [routes, auto]);

  const live = list.filter((r) => r.on);
  const first = live[0];
  const movable = canEdit && !smart && list.length > 1;

  function commit(next: Route[], nextAuto: boolean, text?: string) {
    const before = [list, smart] as const;
    setList(next);
    setSmart(nextAuto);
    setNote(null);
    start(async () => {
      const res = await save(next.map((r) => r.id), nextAuto).catch(() => FAILED);
      if (res.error) { setList(before[0]); setSmart(before[1]); }
      setNote(res.error ? { ok: false, text: res.error } : { ok: true, text: text ?? `Salvo. ${next.find((r) => r.on)?.label ?? 'A primeira'} recebe as próximas vendas, em todos os links e produtos.` });
    });
  }

  function move(from: number, to: number) {
    if (to < 0 || to >= list.length || to === from) return;
    const next = [...list];
    next.splice(to, 0, ...next.splice(from, 1));
    commit(next, false);
  }

  function grab(e: PointerEvent<HTMLButtonElement>, from: number) {
    if (e.button || pending) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setOpen(null);
    const rects = [...box.current!.children].map((el) => el.getBoundingClientRect());
    hold.current = { y: e.clientY, mids: rects.map((r) => r.top + r.height / 2) };
    setDrag({ from, to: from, dy: 0, h: rects[from].height });
  }

  function pull(e: PointerEvent) {
    const h = hold.current;
    if (!h || !drag) return;
    const dy = e.clientY - h.y;
    const at = h.mids[drag.from] + dy;
    setDrag({ ...drag, dy, to: h.mids.filter((m, i) => i !== drag.from && m < at).length });
  }

  function drop(cancel = false) {
    if (!drag) return;
    hold.current = null;
    setDrag(null);
    if (!cancel) move(drag.from, drag.to);
  }

  function arrows(e: KeyboardEvent, i: number) {
    const d = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (!d || pending) return;
    e.preventDefault();
    move(i, i + d);
  }

  const shift = (i: number): CSSProperties | undefined => {
    if (!drag) return undefined;
    if (i === drag.from) return { transform: `translateY(${drag.dy}px)` };
    const up = i > drag.from && i <= drag.to;
    const down = i < drag.from && i >= drag.to;
    return { transform: up ? `translateY(${-drag.h}px)` : down ? `translateY(${drag.h}px)` : undefined };
  };

  function role(r: Route): string {
    if (!r.on) return 'Em manutenção';
    const n = live.indexOf(r);
    if (!n) return 'Recebe as vendas';
    return live.length === 2 || n === 1 ? `Entra se a ${first.label} recusar` : 'Entra se as de cima recusarem';
  }

  return (
    <>
      {list.length > 1 ? (
        <Seg className="aq-mode" role="group" aria-label="Quem decide a ordem">
          <button type="button" aria-pressed={!smart} disabled={!canEdit || pending} onClick={() => smart && commit(list, false, 'Agora a ordem é a que você deixar na lista.')}>Eu escolho a ordem</button>
          <button type="button" aria-pressed={smart} disabled={!canEdit || pending} onClick={() => !smart && commit(list, true, 'Ordem automática ligada.')}>Automática</button>
        </Seg>
      ) : null}
      {smart ? <p className="aq-say">A cada hora, a que mais converte vai para o topo.</p> : movable ? <p className="aq-say">Arraste para mudar a ordem. Toque em uma para ver os detalhes.</p> : null}

      <div className={`aq-flow${drag ? ' moving' : ''}`}>
      <p className="aq-in">Nova venda<i className="aq-link" aria-hidden="true" /></p>
      <ol ref={box} className="aq-list">
        {list.map((r, i) => {
          const { own, few, rate, seconds } = r.stats;
          const swap = swaps.find((s) => s.id === r.id);
          return (
            <li key={r.id} style={shift(i)} className={`${r === first ? 'on' : r.on ? '' : 'off'}${drag?.from === i ? ' held' : ''}`}>
              <div className="aq-card">
              <div className="aq-row">
                <button type="button" className="aq-open" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>
                  <Dial rate={rate} name={r.label} />
                  <span><b>{r.label}</b><small>{role(r)}</small></span>
                </button>
                {movable ? (
                  <button type="button" className="aq-grip" aria-label={`Mover ${r.label}. Posição ${i + 1} de ${list.length}. Use as setas para cima e para baixo.`}
                    onPointerDown={(e) => grab(e, i)} onPointerMove={pull} onPointerUp={() => drop()} onPointerCancel={() => drop(true)} onKeyDown={(e) => arrows(e, i)}>
                    <svg viewBox="0 0 12 18" aria-hidden="true">{[3, 9, 15].flatMap((y) => [3, 9].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.5" />))}</svg>
                  </button>
                ) : <span className="aq-pos">{i + 1}</span>}
              </div>
              {swap ? <p className="aq-swap">{swapText(swap)}</p> : null}
              {open === r.id ? (
                <div className="aq-more">
                  <dl>
                    <div><dt>Conversão em toda a Athenys</dt><dd>{rate === null ? 'Sem vendas ainda' : `${pct(rate)}%${few ? ', com poucas vendas' : ''}`}</dd></div>
                    <div><dt>Conversão na sua conta</dt><dd>{own.total ? `${pct(own.paid / own.total)}%` : 'Sem vendas'}</dd></div>
                    <div><dt>Tempo médio até pagar</dt><dd>{seconds === null ? 'Sem vendas' : duration(seconds)}</dd></div>
                    <div><dt>Sua taxa</dt><dd>{fee}</dd></div>
                  </dl>
                  {r.needsPayer ? <p className="small muted">Só gera o Pix com {r.needsPhone ? 'CPF, e-mail e celular' : 'CPF e e-mail'} do comprador.</p> : null}
                  {movable && r.on && r !== first ? <button type="button" className="btn-sm btn-primary" disabled={pending} onClick={() => { setOpen(null); commit([r, ...list.filter((x) => x !== r)], false); }}>Colocar em primeiro</button> : null}
                </div>
              ) : null}
              </div>
              {/* A chave muda com a ordem: ao soltar o card, a linha se desenha de novo até o próximo. */}
              {i < list.length - 1 ? <i key={`${r.id}>${list[i + 1].id}`} className={`aq-link spare${live.indexOf(r) >= 0 && list.slice(i + 1).some((x) => x.on) ? '' : ' idle'}`} style={{ '--i': i + 1 } as CSSProperties} aria-hidden="true" /> : null}
            </li>
          );
        })}
      </ol>
      </div>
      <p className="aq-note small" role="status">
        {note ? <span className={note.ok ? 'aq-ok' : 'aq-bad'}>{note.text}</span> : !canEdit ? 'Só o dono ou um administrador da conta pode mudar a ordem.' : null}
      </p>
    </>
  );
}

/** Começa um teste A/B: uma pergunta só, com as duas primeiras da fila já marcadas. */
export function AbStart({ routes, canEdit, begin }: { routes: Route[]; canEdit: boolean; begin: (ids: string[]) => Promise<Result> }) {
  const live = routes.filter((r) => r.on);
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState(live.slice(0, 2).map((r) => r.id));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // Marcar a terceira troca a que foi marcada há mais tempo.
  const toggle = (id: string) => setPick((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id].slice(-2)));
  return (
    <section className="aq-ab">
      <h2>Teste A/B</h2>
      <p>Em dúvida entre duas? Metade das vendas vai para cada uma e você vê qual converte mais.</p>
      {open ? (
        <>
          <p className="aq-ask">Quais duas você quer comparar?</p>
          <div className="aq-pick" role="group" aria-label="Quais duas você quer comparar?">
            {live.map((r) => <button key={r.id} type="button" aria-pressed={pick.includes(r.id)} onClick={() => toggle(r.id)}><i />{r.label}</button>)}
          </div>
          <button type="button" className="btn-sm btn-primary" disabled={pick.length !== 2 || pending} onClick={() => start(async () => setError((await begin(pick).catch(() => FAILED)).error))}>{pending ? 'Começando…' : 'Começar o teste'}</button>
        </>
      ) : <button type="button" className="btn-sm btn-primary" disabled={!canEdit} onClick={() => setOpen(true)}>Comparar duas</button>}
      {error ? <p className="aq-bad small" role="alert">{error}</p> : null}
    </section>
  );
}

/** A linha que sai da venda nova e se divide entre as duas do teste. A luz vai uma vez para cada, como as vendas. */
function Fork() {
  const svg = useRef<SVGSVGElement>(null);
  const [ends, setEnds] = useState<number[]>([]);
  useLayoutEffect(() => {
    const box = svg.current!.parentElement!;
    const measure = () => setEnds([...box.querySelectorAll<HTMLElement>('.aq-card')].map((c) => c.offsetTop + c.offsetHeight / 2));
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    measure();
    return () => ro.disconnect();
  }, []);
  const path = (y: number) => `M6 19 V${y - 14} Q6 ${y} 20 ${y} H30`;
  return (
    <svg ref={svg} className="ab-fork" aria-hidden="true">
      {ends.map((y, i) => <path key={i} d={path(y)} className="wire" />)}
      {ends.map((y, i) => <path key={`l${i}`} d={path(y)} pathLength={100} className="light" style={{ '--i': i } as CSSProperties} />)}
    </svg>
  );
}

/** Placar do teste que está rodando, uma adquirente embaixo da outra. */
export function AbBoard({ test, since, reserve, canEdit, end }: { test: AbTest; since: string; reserve: string[]; canEdit: boolean; end: (keep: string | null) => Promise<Result> }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const finish = (keep: string | null) => start(async () => setError((await end(keep).catch(() => FAILED)).error));
  const best = test.sides.find((s) => s.id === test.winner);
  const paused = test.sides.find((s) => s.paused);
  return (
    <section className="aq-ab live">
      <h2>Teste A/B rodando</h2>
      <p>Desde {since}. Cada venda nova vai para uma, na vez dela.</p>
      <div className={`ab-flow${paused ? ' paused' : ''}`}>
      <p className="aq-in">Nova venda</p>
      <Fork />
      <ul className="ab-sides">
        {test.sides.map((s) => (
          <li key={s.id || s.label} className={`aq-card${best === s ? ' best' : ''}`}>
            <div><b>{s.label}</b><strong className={s.rate === null ? 'none' : undefined}>{s.rate === null ? 'Sem dados' : `${pct(s.rate)}%`}</strong></div>
            <span className="ab-bar" aria-hidden="true"><i style={{ width: `${(s.rate ?? 0) * 100}%` }} /></span>
            <small>{s.done ? `${s.paid} de ${sales(s.done)} ${s.paid === 1 ? 'paga' : 'pagas'}` : 'Nenhuma venda terminada ainda'}{s.open ? ` · ${s.open} no prazo para pagar` : ''}{s.refused ? ` · recusou ${times(s.refused)}` : ''}</small>
          </li>
        ))}
      </ul>
      </div>
      <p className="ab-say">
        {paused ? `Em pausa: a ${paused.label} está em manutenção. As vendas seguem pela outra.`
          : best ? `A ${best.label} converte mais, e a diferença já é confiável.`
            : test.missing ? `Ainda é cedo para decidir: faltam pelo menos ${sales(test.missing)}.`
              : 'Empate até agora. A diferença ainda pode ser sorte.'}
      </p>
      <p className="small muted">Se uma das duas recusar, a outra entra na hora{reserve.length ? `. Depois ${reserve.length > 1 ? 'vêm' : 'vem'} ${reserve.join(', ')}` : ''}.</p>
      {canEdit ? (
        <div className="aq-acts">
          {best ? <button type="button" className="btn-sm btn-primary" disabled={pending} onClick={() => finish(best.id)}>Ficar com a {best.label}</button> : null}
          <button type="button" className="btn-sm btn-quiet" disabled={pending} onClick={() => finish(null)}>Encerrar o teste</button>
        </div>
      ) : null}
      {error ? <p className="aq-bad small" role="alert">{error}</p> : null}
    </section>
  );
}
