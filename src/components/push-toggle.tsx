'use client';

import { useEffect, useState } from 'react';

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

/** Três vendas pendentes e três aprovadas, com valores diferentes (TEST_SALES em src/lib/domain/push.ts). */
const TEST_STEPS = 6;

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
      setState('on');
      setMessage('Notificações ativadas neste aparelho.');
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
      setState('off');
      setMessage('Notificações desativadas neste aparelho.');
    } catch {
      setMessage('Não foi possível desativar. Tente novamente.');
    } finally {
      setBusy(false);
    }
  }

  async function sendTest() {
    setBusy(true);
    setMessage(null);
    try {
      // Um aviso por vez, com intervalo, para cada um aparecer e tocar.
      let sent = 0;
      for (let step = 0; step < TEST_STEPS; step++) {
        setMessage(`Enviando aviso ${step + 1} de ${TEST_STEPS}…`);
        const res = await fetch('/api/push/test', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ step }),
        });
        const data = (await res.json().catch(() => null)) as { error?: string; sent?: number } | null;
        if (!res.ok) throw new Error(data?.error ?? 'Falha ao enviar o teste.');
        sent = data?.sent ?? 0;
        if (step < TEST_STEPS - 1) await new Promise((r) => setTimeout(r, 2500));
      }
      setMessage(`${TEST_STEPS} avisos enviados para ${sent} aparelho(s), entre vendas pendentes e aprovadas.`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Falha ao enviar o teste.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      {state === 'loading' ? <p className="small muted">Verificando notificações…</p> : null}

      {state === 'not-configured' ? (
        <p className="small">As notificações ainda não foram configuradas neste ambiente (chaves VAPID ausentes).</p>
      ) : null}

      {state === 'ios-install' ? (
        <div className="stack">
          <p className="small">
            <strong>No iPhone, primeiro instale o app:</strong> toque em <strong>Compartilhar</strong> e depois em{' '}
            <strong>Adicionar à Tela de Início</strong>. Abra o Athenys Pay pelo ícone da tela inicial e volte a esta página para ativar as notificações.
          </p>
        </div>
      ) : null}

      {state === 'unsupported' ? <p className="small">Este navegador não oferece notificações push. Use o app instalado ou um navegador atualizado.</p> : null}

      {state === 'denied' ? (
        <p className="small">
          As notificações estão bloqueadas para este site. Libere nas configurações do navegador ou do iPhone (Ajustes → Notificações → Athenys Pay) e tente de novo.
        </p>
      ) : null}

      {state === 'off' ? (
        <button className="btn-primary" type="button" onClick={enable} disabled={busy}>
          {busy ? 'Ativando…' : 'Ativar notificações neste aparelho'}
        </button>
      ) : null}

      {state === 'on' ? (
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          <span className="badge badge-success">Ativadas neste aparelho</span>
          <button className="btn-sm" type="button" onClick={sendTest} disabled={busy}>
            Enviar vendas de teste
          </button>
          <button className="btn-sm" type="button" onClick={disable} disabled={busy}>
            Desativar
          </button>
        </div>
      ) : null}

      {message ? <p className="small" role="status">{message}</p> : null}
    </div>
  );
}
