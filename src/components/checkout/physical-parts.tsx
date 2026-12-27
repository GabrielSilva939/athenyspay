'use client';

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { CopyButton } from '@/components/client-ui';
import type { PixOrder } from '@/lib/physical';
import { Icon, type IconName } from './physical-icons';
import { PixCountdown } from './pix-countdown';
import { brl } from './shared';

/** Peças do checkout de produto físico. */

export const STEPS = ['Identificação', 'Entrega', 'Pagamento'] as const;
export const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Valor que conta até o novo total, em vez de trocar de repente. */
export function Ticker({ cents }: { cents: number }) {
  const [shown, setShown] = useState(cents);
  const from = useRef(cents);
  useEffect(() => {
    if (from.current === cents) return;
    const start = from.current;
    let begin = 0;
    let id = 0;
    const tick = (now: number) => {
      begin ||= now;
      const x = calm() ? 1 : Math.min(1, (now - begin) / 520);
      from.current = Math.round(start + (cents - start) * (1 - (1 - x) ** 4));
      setShown(from.current);
      if (x < 1) id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [cents]);
  return <>{brl(shown)}</>;
}

export function Field({ label, error, ok, children }: { label: string; error?: string; ok?: boolean; children: ReactNode }) {
  return (
    <label className={`px-field${error ? ' bad' : ok ? ' ok' : ''}`}>
      {label}
      <span className="px-control">{children}{ok && !error ? <Icon name="check" size={18} stroke={2.4} /> : null}</span>
      {error ? <small className="px-err" role="alert">{error}</small> : null}
    </label>
  );
}

/** Etapa: aberta na vez dela, resumida depois de pronta e trancada enquanto não chega. */
export function Step({ i, at, hint, done, wait, onEdit, children }: { i: number; at: number; hint: string; done?: ReactNode; wait: string; onEdit: (i: number) => void; children: ReactNode }) {
  const state = i === at ? 'now' : i < at ? 'done' : 'next';
  return (
    <section className={`px-step ${state}`} data-step={i} aria-current={state === 'now' ? 'step' : undefined}>
      <header>
        <span className="num" aria-hidden="true"><Icon name={state === 'done' ? 'check' : (['user', 'pin', 'pix'] as const)[i]} size={20} stroke={state === 'done' ? 2.6 : 1.8} /></span>
        <div>
          <h2>{STEPS[i]}</h2>
          {state === 'done' ? <p className="sum">{done}</p> : state === 'now' ? <p>{hint}</p> : null}
        </div>
        {state === 'done' ? <button type="button" className="ck-link" onClick={() => onEdit(i)} aria-label={`Editar ${STEPS[i]}`}>Editar</button> : <span className="of">{i + 1} de 3</span>}
      </header>
      {state === 'next' ? <p className="px-wait"><Icon name="lock" size={17} />{wait}</p> : null}
      <div className="px-fold" inert={state !== 'now'}><div><div className="px-fold-in">{children}</div></div></div>
    </section>
  );
}

/** Linha das etapas, com o caminhãozinho andando até a etapa atual. */
export function Progress({ at }: { at: number }) {
  return (
    <div className="px-progress" style={{ '--at': Math.min(at, 2) / 2 } as CSSProperties} aria-hidden="true">
      <div className="line"><i /><span><MiniTruck /></span></div>
      <ol>{STEPS.map((s, i) => <li key={s} className={i <= at ? 'on' : ''}>{s}</li>)}</ol>
    </div>
  );
}

export type Goal = { icon: IconName; from: number; name: string; photo?: string | null };

/** Frete grátis e brinde na mesma linha: mostra quanto falta para o próximo e o que já foi liberado. */
export function Goals({ goals, subtotal }: { goals: Goal[]; subtotal: number }) {
  if (!goals.length) return null;
  const list = [...goals].sort((a, b) => a.from - b.from);
  const next = list.find((g) => subtotal < g.from);
  const last = list[list.length - 1].from;
  const won = list.filter((g) => subtotal >= g.from).map((g) => g.name);
  return (
    <div className={`px-goals${next ? '' : ' ok'}`}>
      <p>{next ? <>Falta só <b>{brl(next.from - subtotal)}</b> para ganhar <b>{next.name}</b></> : <>Você ganhou <b>{won.join(' e ')}</b></>}</p>
      <div className="track">
        <i style={{ width: `${Math.min(100, (subtotal / last) * 100)}%` }} />
        {list.map((g) => (
          <span key={g.icon} className={subtotal >= g.from ? 'on' : ''} style={{ left: `${(g.from / last) * 100}%` }}><Icon name={g.icon} size={16} /></span>
        ))}
      </div>
    </div>
  );
}

/** O que acontece depois do pagamento, para o comprador saber antes de pagar. */
export function AfterPayment({ deadline }: { deadline: string | null }) {
  const steps: [IconName, string, string][] = [
    ['pix', 'Pagamento confirmado', 'O Pix cai em segundos e a loja é avisada na hora.'],
    ['box', 'Pedido preparado', 'A loja separa e embala o seu pedido.'],
    ['truck', 'Pedido enviado', deadline ? `Entrega em ${deadline}. Você acompanha pela página do pedido.` : 'Você acompanha pela página do pedido.'],
  ];
  return (
    <div className="ck-card px-after">
      <h2>Depois do pagamento</h2>
      <ol>{steps.map(([icon, title, text]) => <li key={icon}><span><Icon name={icon} size={18} /></span><div><strong>{title}</strong><p>{text}</p></div></li>)}</ol>
    </div>
  );
}

export function PixPanel({ pix, onBack, onPaid }: { pix: PixOrder; onBack: () => void; onPaid: () => void }) {
  const [status, setStatus] = useState<'pending' | 'paid' | 'expired'>('pending');
  useEffect(() => {
    if (status !== 'pending') return;
    const t = setInterval(async () => {
      try {
        const r = await fetch(`/api/public/payments/${pix.id}`, { cache: 'no-store' });
        const s = r.ok ? ((await r.json()) as { status: string }).status : 'pending';
        if (s === 'paid') {
          setStatus('paid');
          onPaid();
        } else if (s === 'expired') setStatus('expired');
      } catch {
        /* sem internet por um instante: tenta de novo */
      }
    }, 4000);
    return () => clearInterval(t);
  }, [pix.id, status]);

  if (status === 'expired') {
    return (
      <section className="ck-card px-pix">
        <h2>Este Pix venceu</h2>
        <p>O código passou do prazo antes do pagamento. É só gerar outro.</p>
        <button type="button" className="ck-submit" onClick={onBack}>Gerar um novo Pix</button>
      </section>
    );
  }
  return (
    <section className="ck-card px-pix">
      <header>
        <div><h2>Pague com Pix</h2><p>Assim que o pagamento cair, seu pedido segue para o envio.</p></div>
        <span className="px-clock"><small>Vence em</small><PixCountdown expiresAt={pix.expiresAt} /></span>
      </header>
      <div className="px-amount">{brl(pix.amountCents)}</div>
      <div className="px-pix-body">
        <div className="ck-qr" role="img" aria-label="QR Code do Pix" dangerouslySetInnerHTML={{ __html: pix.qr }} />
        <ol className="ck-howto">
          <li>Abra o app do seu banco e escolha <b>Pix</b>.</li>
          <li>Escaneie o QR Code ou cole o código.</li>
          <li>Confirme. Esta tela muda sozinha.</li>
        </ol>
        <div className="px-copy">
          <code>{pix.code}</code>
          <CopyButton text={pix.code} label="Copiar código Pix" className="ck-submit" />
        </div>
      </div>
      <p className="px-waiting" role="status"><span className="ck-dot" aria-hidden="true" /> {status === 'paid' ? 'Pagamento confirmado!' : 'Aguardando o pagamento'}</p>
      <button type="button" className="ck-link" onClick={onBack}>Alterar o pedido</button>
    </section>
  );
}

const MiniTruck = () => (
  <svg viewBox="0 0 34 22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
    <path d="M2 3h18v13H2zM20 7.500h6l5.500 5v3.500H20z" fill="var(--panel)" /><circle cx="8" cy="17" r="3" fill="var(--panel)" /><circle cx="25" cy="17" r="3" fill="var(--panel)" />
  </svg>
);
