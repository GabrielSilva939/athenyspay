'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { SubmitButton } from './client-ui';
import type { VisitView } from '@/lib/domain/hub-visits';

const QUIET_MS = 10 * 60_000;

/** Busca a lista de poucos em poucos segundos. Para com a aba escondida ou 10 minutos sem uso, para a sessão poder vencer. */
function useVisits(every: number, start: VisitView[]): { visits: VisitView[]; live: boolean } {
  const [visits, setVisits] = useState(start);
  const [live, setLive] = useState(true);
  useEffect(() => setVisits(start), [start]);
  useEffect(() => {
    let last = Date.now();
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const touch = () => { last = Date.now(); setLive(true); };
    const events = ['pointerdown', 'pointermove', 'keydown', 'scroll'] as const;
    events.forEach((e) => addEventListener(e, touch, { passive: true }));
    const tick = async () => {
      const active = Date.now() - last < QUIET_MS;
      setLive(active);
      if (active && document.visibilityState === 'visible') {
        const res = await fetch('/login/hub/visitas', { cache: 'no-store' }).catch(() => null);
        const data = res?.ok ? ((await res.json().catch(() => null)) as { visits: VisitView[] } | null) : null;
        if (data && !stop) setVisits(data.visits);
      }
      if (!stop) timer = setTimeout(tick, every);
    };
    timer = setTimeout(tick, every);
    return () => { stop = true; clearTimeout(timer); events.forEach((e) => removeEventListener(e, touch)); };
  }, [every]);
  return { visits, live };
}

const time = (s: number) => (s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h`);

type Act = (fd: FormData) => Promise<void>;

/** Quem está ou esteve na tela de e-mail e senha, ao vivo. */
export function HubVisits({ initial, block, unblock }: { initial: VisitView[]; block: Act; unblock: Act }) {
  const { visits, live } = useVisits(3000, initial);
  const now = visits.filter((v) => v.live).length;
  return (
    <section className="hub-sec hub-visits">
      <div className="spread"><h2>Tela do /hub</h2><span className={`hub-live${live ? ' on' : ''}`}>{!live ? 'Pausado, mexa na tela para voltar' : now ? `Ao vivo, ${now} na tela agora` : 'Ao vivo, ninguém na tela agora'}</span></div>
      <p className="small muted">Quem abriu a página de e-mail e senha, mesmo sem tentar entrar. O lugar é aproximado, pela internet da pessoa.</p>
      {visits.map((v) => (
        <div className={`list-item hub-row hub-visit${v.live ? ' on' : ''}`} key={v.id}>
          <span>
            <b>{v.known ? `${v.known}, ` : ''}{v.device}{v.live ? <i>Na tela há {time(v.seconds)}</i> : null}</b>
            <small>
              {v.place ?? 'Lugar não informado'}{v.map ? <> (<a href={v.map} target="_blank" rel="noopener noreferrer">ver no mapa</a>)</> : null}{v.ip ? ` · IP ${v.ip}` : ''}{v.screen ? ` · tela ${v.screen}` : ''}
              <br />{v.live ? 'Primeira visita em ' : `Visto em ${v.last}, primeira visita em `}{v.first}{v.count > 1 ? `, ${v.count} visitas` : ''}
              {v.tried ? <><br />Digitou {v.tried} e não entrou{v.misses > 1 ? ` (${v.misses} vezes)` : ''}</> : null}
            </small>
          </span>
          {v.blocked ? (
            <form action={unblock} className="row"><span className="badge badge-danger">Bloqueado, vê 404</span><input type="hidden" name="id" value={v.id} /><SubmitButton className="btn-sm" pendingLabel="Liberando…">Desbloquear</SubmitButton></form>
          ) : v.known ? <span className="badge badge-success">Tem acesso</span> : (
            <form action={block}><input type="hidden" name="id" value={v.id} /><SubmitButton className="btn-sm btn-danger" pendingLabel="Bloqueando…">Bloquear</SubmitButton></form>
          )}
        </div>
      ))}
      {visits.length ? null : <p className="muted">Ninguém abriu a tela ainda.</p>}
    </section>
  );
}

/** Em qualquer página do painel: mostra no topo, na hora, que há alguém de fora na tela de entrada. */
export function HubWatch({ initial }: { initial: VisitView[] }) {
  const { visits } = useVisits(5000, initial);
  const strangers = visits.filter((v) => v.live && !v.known);
  const seen = useRef('');
  const [fresh, setFresh] = useState(false);
  const ids = strangers.map((v) => v.id).sort().join(',');
  useEffect(() => {
    const arrived = ids.split(',').some((id) => id && !seen.current.includes(id));
    seen.current = ids;
    if (!arrived) return;
    setFresh(true);
    const t = setTimeout(() => setFresh(false), 6000);
    return () => clearTimeout(t);
  }, [ids]);
  if (!strangers.length) return null;
  const one = strangers[0];
  return (
    <Link href="/login/hub/seguranca" className={`hub-watch${fresh ? ' fresh' : ''}`} role="status">
      <b>{strangers.length === 1 ? 'Alguém na tela do /hub' : `${strangers.length} pessoas na tela do /hub`}</b>
      {strangers.length === 1 ? <span>{[one.device, one.place].filter(Boolean).join(', ')}</span> : null}
    </Link>
  );
}
