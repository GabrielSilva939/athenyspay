'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { renewNow } from '@/lib/panel-cache';

type Result = { ok?: string; erro?: string };

/** Taxa editada no lugar: salva sem sair da tela e diz ao lado se já está valendo. */
export function FeeForm({ action, id, bps, fixedCents, name }: { action: (prev: Result, fd: FormData) => Promise<Result>; id?: string; bps: number; fixedCents: number; name: string }) {
  const [state, submit, pending] = useActionState(action, {});
  const percent = (bps / 100).toFixed(2).replace('.', ',');
  const fixed = (fixedCents / 100).toFixed(2).replace('.', ',');
  const [value, setValue] = useState({ percent, fixed });
  // O servidor devolve o valor gravado: a tela acompanha, inclusive se a outra pessoa mudou.
  useEffect(() => setValue({ percent, fixed }), [percent, fixed]);
  const changed = value.percent !== percent || value.fixed !== fixed;
  return (
    <form action={submit} className="fee">
      {id ? <input type="hidden" name="id" value={id} /> : null}
      <span className="fee-in"><input name="fee_percent" required inputMode="decimal" aria-label={`Taxa em porcentagem de ${name}`} value={value.percent} onChange={(e) => setValue({ ...value, percent: e.target.value })} /><i>%</i></span>
      <span className="fee-in"><i>R$</i><input name="fixed_fee" required inputMode="decimal" aria-label={`Taxa fixa em reais de ${name}`} value={value.fixed} onChange={(e) => setValue({ ...value, fixed: e.target.value })} /></span>
      {changed ? <button type="submit" className="btn-sm btn-primary" disabled={pending}>{pending ? 'Salvando…' : 'Salvar'}</button>
        : <span className={`fee-msg${state.ok ? ' ok' : ''}`} role="status">{state.ok ?? ''}</span>}
      {state.erro && changed && !pending ? <span className="fee-msg erro" role="alert">{state.erro}</span> : null}
    </form>
  );
}

const EVERY_MS = 30_000;
/** Mesmo sem novidade, busca tudo de novo de tempos em tempos (Pix que venceu, por exemplo). */
const FULL_MS = 3 * 60_000;
const QUIET_MS = 10 * 60_000;

/** Números ao vivo: confere a cada 30 segundos se algo mudou, com a aba aberta, e só então busca tudo (assim as páginas prontas do menu não se perdem à toa). Para depois de 10 minutos sem uso, para a sessão poder vencer. */
export function LiveRefresh() {
  const [live, setLive] = useState(true);
  useEffect(() => {
    let last = Date.now();
    let full = Date.now();
    let pulse: string | null = null;
    const look = async () => {
      const res = await fetch('/login/hub/pulso', { cache: 'no-store' }).catch(() => null);
      const now = res?.ok ? await res.text() : null;
      const changed = now === null || (pulse !== null && now !== pulse);
      pulse = now;
      if (!changed && Date.now() - full < FULL_MS) return;
      full = Date.now();
      renewNow();
    };
    void fetch('/login/hub/pulso', { cache: 'no-store' }).then(async (r) => { if (r.ok) pulse ??= await r.text(); }).catch(() => {});
    const touch = () => { last = Date.now(); setLive(true); };
    const events = ['pointerdown', 'keydown', 'scroll'] as const;
    events.forEach((e) => addEventListener(e, touch, { passive: true }));
    const timer = setInterval(() => {
      const active = Date.now() - last < QUIET_MS;
      setLive(active);
      if (active && document.visibilityState === 'visible') void look();
    }, EVERY_MS);
    return () => { clearInterval(timer); events.forEach((e) => removeEventListener(e, touch)); };
  }, []);
  return <span className={`hub-live${live ? ' on' : ''}`}>{live ? 'Ao vivo' : 'Pausado'}</span>;
}

/** Avisos na tela aberta. O <a> comum aciona o :target que destaca o pedido de saque. O que já esperava quando a pessoa entrou aparece nas filas; aqui só o que chega depois. */
export function HubToasts({ notices }: { notices: { key: string; title: string; body: string; href: string }[] }) {
  const seen = useRef<Set<string> | null>(null);
  const [shown, setShown] = useState<typeof notices>([]);
  useEffect(() => {
    const first = !seen.current;
    const known = (seen.current ??= new Set());
    const fresh = notices.filter((n) => !known.has(n.key));
    fresh.forEach((n) => known.add(n.key));
    const waiting = new Set(notices.map((n) => n.key));
    // Some sozinho quando a outra pessoa resolve antes.
    setShown((list) => [...(first ? [] : fresh), ...list.filter((n) => waiting.has(n.key))].slice(0, 3));
  }, [notices]);
  if (!shown.length) return null;
  const close = (key: string) => setShown((list) => list.filter((n) => n.key !== key));
  return (
    <div className="sale-toasts" role="status" aria-live="polite">
      {shown.map((n) => (
        <div key={n.key} className="sale-toast hub-toast">
          <a href={n.href} onClick={() => close(n.key)}><strong>{n.title}</strong><p>{n.body}</p><em>Abrir</em></a>
          <button type="button" aria-label="Fechar aviso" onClick={() => close(n.key)}>×</button>
        </div>
      ))}
    </div>
  );
}

function keyBytes(base64: string): Uint8Array {
  const raw = atob((base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** Liga ou desliga os avisos do painel neste aparelho. Não mexe nos avisos de venda do lojista no mesmo navegador. */
export function HubPush({ publicKey }: { publicKey: string }) {
  const [state, setState] = useState<'loading' | 'off' | 'on' | 'none'>('loading');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const send = async (method: string, body: unknown): Promise<boolean> => {
    const res = await fetch('/login/hub/avisos', { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data = (await res.json().catch(() => null)) as { on?: boolean; error?: string } | null;
    if (!res.ok) throw new Error(data?.error ?? 'Não foi possível mudar os avisos.');
    return !!data?.on;
  };

  useEffect(() => {
    (async () => {
      if (!publicKey || !('serviceWorker' in navigator) || !('PushManager' in window)) return setState('none');
      const sub = await (await navigator.serviceWorker.register('/sw.js')).pushManager.getSubscription();
      setState(sub && (await send('PUT', { endpoint: sub.endpoint })) ? 'on' : 'off');
    })().catch(() => setState('off'));
  }, [publicKey]);

  async function toggle() {
    setBusy(true);
    setMessage('');
    try {
      const reg = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (state === 'on') {
        if (sub) await send('DELETE', { endpoint: sub.endpoint });
        setState('off');
      } else {
        if ((await Notification.requestPermission()) !== 'granted') throw new Error('Libere as notificações deste site no navegador e tente de novo.');
        sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) as BufferSource });
        await send('POST', sub.toJSON());
        setState('on');
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Não foi possível mudar os avisos.');
    } finally {
      setBusy(false);
    }
  }

  if (state === 'none') return <p className="small">Este navegador não recebe avisos. No iPhone, adicione o site à Tela de Início e abra por ela.</p>;
  return (
    <>
      <button type="button" className={`pd-switch${state === 'on' ? ' on' : ''}`} role="switch" aria-checked={state === 'on'} disabled={busy || state === 'loading'} onClick={toggle}>
        <i />{state === 'on' ? 'Ligados aqui' : 'Desligados aqui'}
      </button>
      {message ? <p className="small" role="alert">{message}</p> : null}
    </>
  );
}
