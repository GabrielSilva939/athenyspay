'use client';

import { useEffect, useRef, useState } from 'react';

type Toast = { key: string; title: string; body: string; href: string };
type Kind = 'sale_paid' | 'sale_pending' | 'withdrawal_requested' | 'withdrawal_approved' | 'withdrawal_paid' | 'withdrawal_rejected';

const SOUND_KEY = 'ath_som_venda';
const POLL_MS = 12_000;
const brl = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Mesmo texto das notificações push (src/lib/domain/push.ts). */
function toastFor(kind: Kind, key: string, cents: number): Toast {
  switch (kind) {
    case 'sale_paid':
      return { key, title: 'Venda aprovada!', body: `Valor: ${brl(cents)}`, href: '/dashboard/cobrancas' };
    case 'sale_pending':
      return { key, title: 'Venda pendente', body: `Pix gerado no valor de ${brl(cents)}`, href: '/dashboard/cobrancas' };
    case 'withdrawal_requested':
      return { key, title: 'Saque solicitado', body: `Valor: ${brl(cents)}`, href: '/dashboard/financeiro' };
    case 'withdrawal_approved':
      return { key, title: 'Saque aprovado', body: `Valor: ${brl(cents)}`, href: '/dashboard/financeiro' };
    case 'withdrawal_paid':
      return { key, title: 'Saque realizado', body: `${brl(cents)} enviado para sua chave Pix`, href: '/dashboard/financeiro' };
    case 'withdrawal_rejected':
      return { key, title: 'Saque recusado', body: `${brl(cents)} voltou para o seu saldo`, href: '/dashboard/financeiro' };
  }
}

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

const SOUND_URL = '/sons/venda.mp3?v=4';
let audio: HTMLAudioElement | null = null;
let unlocked = false;
const blockedListeners = new Set<(blocked: boolean) => void>();
const setBlocked = (b: boolean) => blockedListeners.forEach((fn) => fn(b));

function getAudio(): HTMLAudioElement {
  if (!audio) {
    audio = new Audio(SOUND_URL);
    audio.preload = 'auto';
  }
  return audio;
}

/**
 * O navegador só deixa um site tocar som depois que a pessoa clica ou digita na página.
 * No primeiro clique, toca o som mudo por um instante: daí em diante os avisos tocam sozinhos.
 */
export function unlockSaleSound() {
  if (unlocked) return;
  try {
    const a = getAudio();
    a.muted = true;
    void a
      .play()
      .then(() => {
        a.pause();
        a.currentTime = 0;
        a.muted = false;
        unlocked = true;
        setBlocked(false);
      })
      .catch(() => {
        a.muted = false;
      });
  } catch {
    /* navegador sem áudio */
  }
}

export function playSaleSound() {
  if (!soundEnabled()) return;
  try {
    const a = getAudio();
    a.muted = false;
    a.currentTime = 0;
    void a
      .play()
      .then(() => {
        unlocked = true;
        setBlocked(false);
      })
      .catch((err: unknown) => {
        // Bloqueado porque ninguém clicou na página ainda: mostra o botão para liberar o som.
        if (err instanceof DOMException && err.name === 'NotAllowedError') setBlocked(true);
      });
  } catch {
    /* navegador sem áudio */
  }
}

/**
 * Avisos no painel aberto: o cartão no canto da tela, no formato da notificação do celular.
 * Venda aprovada, venda pendente e saques, todos com o som de venda. Busca a cada 12 segundos e ouve o service worker.
 */
export function SaleAlerts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [blocked, setBlockedState] = useState(false);
  const seen = useRef(new Set<string>());
  const since = useRef(new Date().toISOString());

  // Libera o som no primeiro clique, toque ou tecla em qualquer lugar do painel.
  useEffect(() => {
    blockedListeners.add(setBlockedState);
    const events = ['pointerdown', 'keydown', 'touchstart'] as const;
    const onGesture = () => {
      unlockSaleSound();
      if (unlocked) events.forEach((ev) => window.removeEventListener(ev, onGesture, true));
    };
    events.forEach((ev) => window.addEventListener(ev, onGesture, true));
    return () => {
      blockedListeners.delete(setBlockedState);
      events.forEach((ev) => window.removeEventListener(ev, onGesture, true));
    };
  }, []);

  useEffect(() => {
    let stop = false;
    const show = (t: Toast) => {
      if (seen.current.has(t.key)) return;
      seen.current.add(t.key);
      playSaleSound();
      setToasts((list) => [t, ...list].slice(0, 3));
      setTimeout(() => setToasts((list) => list.filter((x) => x.key !== t.key)), 7000);
    };

    /** Busca os avisos novos e devolve quantos apareceram. */
    async function poll(): Promise<number> {
      if (stop) return 0;
      let shown = 0;
      try {
        const res = await fetch(`/api/painel/vendas?desde=${encodeURIComponent(since.current)}`, { cache: 'no-store' });
        if (res.ok) {
          const data = (await res.json()) as { now: string; events?: { key: string; kind: Kind; amount_cents: number }[] };
          since.current = data.now;
          for (const e of data.events ?? []) {
            if (!seen.current.has(e.key)) shown++;
            show(toastFor(e.kind, e.key, e.amount_cents));
          }
        }
      } catch {
        /* sem rede: tenta de novo na próxima */
      }
      return shown;
    }
    const timer = setInterval(() => void poll(), POLL_MS);
    const onVisible = () => document.visibilityState === 'visible' && void poll();
    document.addEventListener('visibilitychange', onVisible);

    // Push chegou com a aba aberta: o service worker avisa, o painel busca o aviso e toca o som na hora.
    const onSw = async (e: MessageEvent) => {
      if (e.data?.type !== 'athenys:sale') return;
      const tag = String(e.data.tag || '');
      const shown = await poll();
      // Push de teste (ou aviso que a busca não trouxe): toca o som mesmo assim, uma vez por aviso.
      const already = [...seen.current].some((k) => k === tag || k.startsWith(`${tag}:`) || k === tag.replace(/^payment:/, 'pending:'));
      if (shown || already || seen.current.has(`push:${tag}`)) return;
      if (tag && tag !== 'test') seen.current.add(`push:${tag}`);
      playSaleSound();
    };
    navigator.serviceWorker?.addEventListener('message', onSw);

    const onTest = (e: Event) => {
      const kind = ((e as CustomEvent).detail as Kind | undefined) ?? 'sale_paid';
      show(toastFor(kind, `teste-local:${kind}:${Date.now()}`, 9700));
    };
    window.addEventListener('athenys:test-sale', onTest);

    return () => {
      stop = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      navigator.serviceWorker?.removeEventListener('message', onSw);
      window.removeEventListener('athenys:test-sale', onTest);
    };
  }, []);

  if (!toasts.length && !blocked) return null;
  return (
    <div className="sale-toasts" role="status" aria-live="polite">
      {blocked ? (
        <button
          type="button"
          className="sale-toast sale-sound-unlock"
          onClick={() => {
            unlockSaleSound();
            playSaleSound();
          }}
        >
          <img src="/icon-192.png?v=2" alt="" width={38} height={38} />
          <div>
            <div className="sale-toast-app">
              <span>ATHENYS PAY</span>
            </div>
            <strong>Ativar o som dos avisos</strong>
            <p>Clique aqui uma vez para liberar o som no navegador.</p>
          </div>
        </button>
      ) : null}
      {toasts.map((t) => (
        <a key={t.key} href={t.href} className="sale-toast">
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
        Tocar o som nos avisos com o painel aberto
      </label>
      <button type="button" className="btn btn-sm" onClick={() => window.dispatchEvent(new CustomEvent('athenys:test-sale', { detail: 'sale_paid' }))}>
        Testar venda aprovada
      </button>
      <button type="button" className="btn btn-sm" onClick={() => window.dispatchEvent(new CustomEvent('athenys:test-sale', { detail: 'sale_pending' }))}>
        Testar venda pendente
      </button>
      <button type="button" className="btn btn-sm" onClick={() => window.dispatchEvent(new CustomEvent('athenys:test-sale', { detail: 'withdrawal_paid' }))}>
        Testar saque realizado
      </button>
    </div>
  );
}
