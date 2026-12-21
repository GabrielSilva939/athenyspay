'use client';

import { useEffect, useRef, useState } from 'react';

type Toast = { key: string; title: string; body: string };

const SOUND_KEY = 'ath_som_venda';
const POLL_MS = 12_000;
const brl = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function soundEnabled(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setSoundEnabled(on: boolean) {
  try {
    localStorage.setItem(SOUND_KEY, on ? '1' : '0');
  } catch {
    /* sem armazenamento: fica ligado */
  }
}

let audio: HTMLAudioElement | null = null;
export function playSaleSound() {
  if (!soundEnabled()) return;
  try {
    audio ??= new Audio('/sons/venda.mp3?v=2');
    audio.currentTime = 0;
    void audio.play().catch(() => undefined);
  } catch {
    /* navegador sem áudio */
  }
}

/**
 * Aviso de venda no painel aberto: o cartão no canto da tela, no formato da notificação do celular,
 * e o som de venda. Busca as vendas novas a cada 12 segundos e também ouve o aviso do service worker.
 */
export function SaleAlerts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seen = useRef(new Set<string>());
  const since = useRef(new Date().toISOString());

  useEffect(() => {
    let stop = false;
    const show = (t: Toast) => {
      if (seen.current.has(t.key)) return;
      seen.current.add(t.key);
      playSaleSound();
      setToasts((list) => [t, ...list].slice(0, 3));
      setTimeout(() => setToasts((list) => list.filter((x) => x.key !== t.key)), 7000);
    };

    async function poll() {
      if (stop) return;
      try {
        const res = await fetch(`/api/painel/vendas?desde=${encodeURIComponent(since.current)}`, { cache: 'no-store' });
        if (res.ok) {
          const data = (await res.json()) as { now: string; sales: { id: string; net_cents: number }[] };
          since.current = data.now;
          for (const s of data.sales) show({ key: `payment:${s.id}`, title: 'Venda aprovada! 💰', body: `Sua comissão: ${brl(s.net_cents)}` });
        }
      } catch {
        /* sem rede: tenta de novo na próxima */
      }
    }
    const timer = setInterval(poll, POLL_MS);
    const onVisible = () => document.visibilityState === 'visible' && void poll();
    document.addEventListener('visibilitychange', onVisible);

    // Push chegou com a aba aberta: o service worker avisa e o som toca na hora.
    const onSw = (e: MessageEvent) => {
      if (e.data?.type === 'athenys:sale') {
        if (e.data.tag && seen.current.has(e.data.tag)) return;
        void poll();
        if (e.data.tag) {
          seen.current.add(e.data.tag);
          playSaleSound();
        }
      }
    };
    navigator.serviceWorker?.addEventListener('message', onSw);

    const onTest = () => show({ key: `test:${Date.now()}`, title: 'Venda aprovada! 💰', body: 'Sua comissão: R$ 97,00' });
    window.addEventListener('athenys:test-sale', onTest);

    return () => {
      stop = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      navigator.serviceWorker?.removeEventListener('message', onSw);
      window.removeEventListener('athenys:test-sale', onTest);
    };
  }, []);

  if (!toasts.length) return null;
  return (
    <div className="sale-toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <a key={t.key} href="/dashboard/cobrancas" className="sale-toast">
          <img src="/icon-192.png?v=2" alt="" width={38} height={38} />
          <div>
            <div className="sale-toast-app">
              <span>ATHENYS PAY</span>
              <span>agora</span>
            </div>
            <strong>{t.title}</strong>
            <p>{t.body}</p>
          </div>
        </a>
      ))}
    </div>
  );
}

/** Botões da página de notificações: ligar o som e testar o aviso. */
export function SaleSoundControls() {
  const [on, setOn] = useState(true);
  useEffect(() => setOn(soundEnabled()), []);
  return (
    <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
      <label className="check" style={{ margin: 0 }}>
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            setOn(e.target.checked);
            setSoundEnabled(e.target.checked);
          }}
        />{' '}
        Tocar o som de venda com o painel aberto
      </label>
      <button type="button" className="btn btn-sm" onClick={() => window.dispatchEvent(new Event('athenys:test-sale'))}>
        Testar aviso e som
      </button>
    </div>
  );
}
