'use client';

import { useEffect, useState } from 'react';
import { setSoundEnabled } from './sale-alerts';

type UiState = 'loading' | 'not-configured' | 'ios-install' | 'unsupported' | 'denied' | 'off' | 'on';

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.getRegistration('/sw.js');
  return reg ? reg.pushManager.getSubscription() : null;
}

/** Uma chave só: liga e desliga os avisos (e o som deles com o painel aberto) neste aparelho. */
export function PushToggle({ publicKey, configured }: { publicKey: string; configured: boolean }) {
  const [state, setState] = useState<UiState>('loading');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      if (!configured) return setState('not-configured');
      const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
      const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
      if (isIOS && !standalone) return setState('ios-install');
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return setState('unsupported');
      if (Notification.permission === 'denied') return setState('denied');
      const reg = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      setState(sub ? 'on' : 'off');
    })().catch(() => setState('unsupported'));
  }, [configured]);

  async function enable() {
    setBusy(true);
    setMessage(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setState(permission === 'denied' ? 'denied' : 'off');
        setMessage('A permissão para notificações não foi concedida.');
        return;
      }
      const reg = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource }));
      const res = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(sub.toJSON()),
      });
      if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? 'Não foi possível ativar.');
      setSoundEnabled(true);
      setState('on');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Não foi possível ativar.');
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setMessage(null);
    try {
      const sub = await currentSubscription();
      if (sub) {
        await fetch('/api/push/subscribe', {
          method: 'DELETE',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        });
        await sub.unsubscribe();
      }
      setSoundEnabled(false);
      setState('off');
    } catch {
      setMessage('Não foi possível desativar. Tente novamente.');
    } finally {
      setBusy(false);
    }
  }

  const hint: Record<UiState, string> = {
    loading: 'Vendas, Pix gerado e saques.',
    on: 'Ligadas neste aparelho. Você recebe vendas, Pix gerado e saques.',
    off: 'Desligadas neste aparelho.',
    'not-configured': 'As notificações estão sendo ativadas pela Athenys.',
    'ios-install': 'No iPhone, toque em Compartilhar e em Adicionar à Tela de Início. Abra a Athenys por esse ícone e volte aqui para ligar.',
    unsupported: 'Este navegador não tem notificações. Use o Chrome ou o aplicativo da Athenys na tela de início.',
    denied: 'Estão bloqueadas para este site. Libere nos ajustes do navegador ou do celular e volte aqui.',
  };
  const can = state === 'on' || state === 'off';
  return (
    <div className="nt-row">
      <span>
        <b id="nt-label">Receber notificações</b>
        <small role="status">{message ?? hint[state]}</small>
      </span>
      <button type="button" role="switch" aria-checked={state === 'on'} aria-labelledby="nt-label" className={`pd-switch${state === 'on' ? ' on' : ''}`} disabled={busy || !can} onClick={state === 'on' ? disable : enable}><i /></button>
    </div>
  );
}
