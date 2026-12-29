'use client';

import { useEffect, useState } from 'react';

const KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'src', 'sck', 'fbclid'] as const;
type Data = Partial<Record<(typeof KEYS)[number] | 'visitor' | 'fbc' | 'fbp' | 'page_url', string>>;
const STORE = 'ath_trk';
const MAX_AGE = 7 * 86_400_000;

function cookie(name: string): string | undefined {
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : undefined;
}

function visitorId(): string {
  try {
    let v = localStorage.getItem('ath_vid');
    if (!v || !/^[A-Za-z0-9_-]{8,64}$/.test(v)) {
      v = (crypto.randomUUID?.() ?? `${Date.now()}${Math.random()}`).replace(/[^A-Za-z0-9]/g, '').slice(0, 32);
      localStorage.setItem('ath_vid', v);
    }
    return v;
  } catch {
    return `${Date.now()}${Math.random()}`.replace(/\D/g, '').slice(0, 24);
  }
}

/**
 * Rastreamento do checkout: guarda as UTMs da URL (último clique, por 7 dias), conta a visita
 * e manda tudo junto com o pedido em campos ocultos. Nada de dado pessoal sai daqui.
 */
export function TrackingFields({ linkId }: { linkId: string }) {
  const [data, setData] = useState<Data>({});
  useEffect(() => {
    // Só no checkout público: a prévia do construtor no painel não conta visita.
    const api = window.location.pathname.startsWith('/c/');
    if (!api && !window.location.pathname.startsWith('/l/')) return;
    const url = new URL(window.location.href);
    const fromUrl: Data = {};
    for (const k of KEYS) {
      const v = url.searchParams.get(k);
      if (v) fromUrl[k] = v.slice(0, 500);
    }
    let utm: Data = fromUrl;
    try {
      if (Object.keys(fromUrl).length) {
        localStorage.setItem(STORE, JSON.stringify({ at: Date.now(), v: fromUrl }));
      } else {
        const saved = JSON.parse(localStorage.getItem(STORE) ?? 'null') as { at: number; v: Data } | null;
        if (saved && Date.now() - saved.at < MAX_AGE) utm = saved.v;
      }
    } catch {
      /* navegador sem localStorage: usa só a URL */
    }
    const visitor = visitorId();
    const full: Data = { ...utm, visitor, fbc: cookie('_fbc'), fbp: cookie('_fbp'), page_url: window.location.href.slice(0, 1000) };
    setData(full);
    // A visita é contada por link de pagamento: o checkout da API não tem um.
    if (api) return;
    const key = `ath_vis_${linkId}`;
    try {
      const last = Number(sessionStorage.getItem(key) ?? 0);
      if (Date.now() - last < 30 * 60_000) return;
      sessionStorage.setItem(key, String(Date.now()));
    } catch {
      /* ignora */
    }
    const body = JSON.stringify({
      link: linkId,
      visitor,
      device: window.matchMedia('(max-width: 760px)').matches ? 'mobile' : 'desktop',
      utm_source: utm.utm_source,
      utm_medium: utm.utm_medium,
      utm_campaign: utm.utm_campaign,
      utm_content: utm.utm_content,
      utm_term: utm.utm_term,
    });
    fetch('/api/public/rastreio', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {});
  }, [linkId]);

  // Os cookies da Meta podem surgir depois que o pixel carrega: relê na hora de enviar.
  useEffect(() => {
    const t = setTimeout(() => setData((d) => ({ ...d, fbc: d.fbc ?? cookie('_fbc'), fbp: d.fbp ?? cookie('_fbp') })), 2500);
    return () => clearTimeout(t);
  }, []);

  return (
    <>
      {Object.entries(data).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
    </>
  );
}
