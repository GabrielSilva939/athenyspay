'use client';

import { useEffect, useLayoutEffect, useState } from 'react';

const KEY = 'hub-dentro';
/** A sessão do painel dura no máximo 12 horas. */
const MAX_MS = 12 * 3_600_000;
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** Dentro do painel: deixa anotado neste navegador que há uma sessão aberta. A anotação não dá acesso a nada. */
export function HubInside() {
  useEffect(() => {
    const mark = () => { try { localStorage.setItem(KEY, String(Date.now())); } catch { /* navegação privada */ } };
    mark();
    const timer = setInterval(mark, 60_000);
    return () => clearInterval(timer);
  }, []);
  return null;
}

/**
 * Tela de entrada de quem já está dentro. O navegador pode não mandar a sessão ao voltar de um arquivo ou de outro site
 * (o cookie é SameSite=Strict): aqui a página pergunta de novo, já de dentro do próprio site, e devolve a pessoa ao lugar em que estava.
 */
export function HubResume({ to }: { to: string }) {
  const [checking, setChecking] = useState(false);
  useIsoLayoutEffect(() => {
    let gone = false;
    const check = async () => {
      let at = 0;
      try { at = Number(localStorage.getItem(KEY)); } catch { /* navegação privada */ }
      if (!at || Date.now() - at > MAX_MS) return;
      setChecking(true);
      const res = await fetch('/login/hub/sessao', { cache: 'no-store' }).catch(() => null);
      if (gone) return;
      // Voltou agora mesmo e caiu aqui de novo: mostra a entrada em vez de ficar indo e voltando.
      const last = Number(sessionStorage.getItem(KEY));
      if (res?.status === 204 && Date.now() - last > 5_000) {
        sessionStorage.setItem(KEY, String(Date.now()));
        return location.replace(to);
      }
      if (res?.status === 404) try { localStorage.removeItem(KEY); } catch { /* navegação privada */ }
      setChecking(false);
    };
    void check();
    // A tela guardada pelo navegador volta como estava, sem montar de novo.
    const back = (e: PageTransitionEvent) => { if (e.persisted) void check(); };
    addEventListener('pageshow', back);
    return () => { gone = true; removeEventListener('pageshow', back); };
  }, [to]);
  return checking ? <div className="hub-resume" role="status"><i className="mark" />Voltando para o painel…</div> : null;
}
