'use client';

import { useEffect, useRef, useState } from 'react';

type Toast = { key: string; title: string; body: string; href: string; sound?: boolean };
type Kind = 'sale_paid' | 'sale_pending' | 'withdrawal_requested' | 'withdrawal_approved' | 'withdrawal_paid' | 'withdrawal_rejected';

const SOUND_KEY = 'ath_som_venda';
const POLL_MS = 12_000;
const brl = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Mesmo texto das notificações push (src/lib/domain/push.ts). */
function toastFor(kind: Kind, key: string, cents: number): Toast {
  switch (kind) {
    case 'sale_paid':
      return { key, title: 'Venda aprovada! 💰', body: `Sua comissão: ${brl(cents)}`, href: '/dashboard/cobrancas', sound: true };
    case 'sale_pending':
      return { key, title: 'Venda pendente ⏳', body: `Pix gerado · Valor: ${brl(cents)}`, href: '/dashboard/cobrancas' };
    case 'withdrawal_requested':
      return { key, title: 'Saque solicitado', body: `Valor: ${brl(cents)}`, href: '/dashboard/financeiro' };
    case 'withdrawal_approved':
      return { key, title: 'Saque aprovado ✅', body: `Valor: ${brl(cents)}`, href: '/dashboard/financeiro' };
    case 'withdrawal_paid':
      return { key, title: 'Saque realizado 💸', body: `${brl(cents)} enviado para sua chave Pix`, href: '/dashboard/financeiro' };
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

let audio: HTMLAudioElement | null = null;
export function playSaleSound() {
  if (!soundEnabled()) return;
  try {
    audio ??= new Audio('/sons/venda.mp3?v=4');
    audio.currentTime = 0;
    void audio.play().catch(() => undefined);
  } catch {
    /* navegador sem áudio */
  }
}

/**
 * Avisos no painel aberto: o cartão no canto da tela, no formato da notificação do celular.
 * Venda aprovada (com o som de venda), venda pendente e saques. Busca a cada 12 segundos e ouve o service worker.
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
      if (t.sound) playSaleSound();
      setToasts((list) => [t, ...list].slice(0, 3));
      setTimeout(() => setToasts((list) => list.filter((x) => x.key !== t.key)), 7000);
    };

    async function poll() {
      if (stop) return;
      try {
        const res = await fetch(`/api/painel/vendas?desde=${encodeURIComponent(since.current)}`, { cache: 'no-store' });
        if (res.ok) {
          const data = (await res.json()) as { now: string; events?: { key: string; kind: Kind; amount_cents: number }[] };
          since.current = data.now;
          for (const e of data.events ?? []) show(toastFor(e.kind, e.key, e.amount_cents));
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

    const onTest = (e: Event) => {
      const kind = ((e as CustomEvent).detail as Kind | undefined) ?? 'sale_paid';
      show(toastFor(kind, `test:${kind}:${Date.now()}`, 9700));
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

  if (!toasts.length) return null;
  return (
    <div className="sale-toasts" role="status" aria-live="polite">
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
        Tocar o som de venda com o painel aberto
      </label>
      <button type="button" className="btn btn-sm" onClick={() => window.dispatchEvent(new CustomEvent('athenys:test-sale', { detail: 'sale_paid' }))}>
        Testar venda aprovada (com som)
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
