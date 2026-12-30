'use client';

import { useEffect } from 'react';

type Hints = { platform?: string; getHighEntropyValues?: (keys: string[]) => Promise<{ model?: string; platform?: string; platformVersion?: string }> };

/** Avisa o painel que a tela de entrada está aberta. Se a visita for bloqueada, recarrega e cai no 404. */
export function HubPresence({ seconds }: { seconds: number }) {
  useEffect(() => {
    let stop = false;
    let details: Record<string, string> | null = null;
    const started = Date.now();
    const beat = async () => {
      if (stop || document.visibilityState !== 'visible' || Date.now() - started > 60 * 60_000) return;
      if (!details) {
        const ua = (navigator as unknown as { userAgentData?: Hints }).userAgentData;
        const h = await ua?.getHighEntropyValues?.(['model', 'platformVersion']).catch(() => undefined);
        const ios = navigator.userAgent.match(/(?:iPhone )?OS (\d+[_.\d]*) like Mac/)?.[1]?.replace(/_/g, '.');
        // O Windows informa um número interno, que confundiria.
        const system = ios ? `iOS ${ios}` : h?.platform && h.platform !== 'Windows' && h.platformVersion ? `${h.platform} ${h.platformVersion.replace(/(\.0)+$/, '')}` : '';
        details = { model: h?.model ?? '', system, screen: `${screen.width}x${screen.height}` };
      }
      const res = await fetch('/login/hub/presenca', { method: 'POST', body: JSON.stringify(details), headers: { 'content-type': 'application/json' } }).catch(() => null);
      if (res?.status === 404 && !stop) location.reload();
    };
    beat();
    const timer = setInterval(beat, seconds * 1000);
    const leave = () => navigator.sendBeacon('/login/hub/presenca', JSON.stringify({ saiu: true }));
    const change = () => { if (document.visibilityState === 'visible') beat(); else leave(); };
    document.addEventListener('visibilitychange', change);
    return () => { stop = true; clearInterval(timer); document.removeEventListener('visibilitychange', change); leave(); };
  }, [seconds]);
  return null;
}
