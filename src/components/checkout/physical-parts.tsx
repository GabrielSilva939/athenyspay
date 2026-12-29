'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CopyButton } from '@/components/client-ui';
import type { BarTimer } from '@/lib/checkout-layout';
import type { CheckoutPerks, PixOrder, ShippingSetup } from '@/lib/physical';
import { Icon, type IconName } from './physical-icons';
import { PixCountdown } from './pix-countdown';
import { brl, clock, useCountdown } from './shared';

/** Peças do checkout de produto físico. */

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

/** Uma pergunta por vez. As outras etapas continuam no formulário, só que escondidas. */
export function Step({ i, at, title, hint, children }: { i: number; at: number; title: string; hint: string; children: ReactNode }) {
  return (
    <section className={`px-step${i === at ? ' now' : ''}`} data-step={i} hidden={i !== at} aria-label={`Etapa ${i + 1} de 3`}>
      <header>
        <h2 tabIndex={-1}>{title}</h2>
        <p>{hint}</p>
      </header>
      <div className="px-step-in">{children}</div>
    </section>
  );
}

type LabelLine = { key: string; name: string; main: string; rest?: string[]; now?: boolean; onEdit?: () => void };

/** Etiqueta de envio: é preenchida enquanto o comprador digita e resume o que ele já respondeu. */
export function ShippingLabel({ lines, code, stamp }: { lines: LabelLine[]; code: string; stamp: string | null }) {
  return (
    <section className="px-label" aria-label="Etiqueta de envio do seu pedido">
      <div className="px-label-in">
        <dl>
          {lines.map((l) => (
            <div key={l.key} className={l.now ? 'now' : ''}>
              <dt>{l.name}</dt>
              <dd>
                {l.main ? <strong>{l.main}</strong> : <span className="px-blank" />}
                {(l.rest ?? []).filter(Boolean).map((r) => <span key={r}>{r}<br /></span>)}
                {!l.main && l.key === 'where' ? <span className="px-blank s" /> : null}
              </dd>
              {l.onEdit ? <button type="button" className="ck-link" onClick={l.onEdit} aria-label={`Alterar ${l.name.toLowerCase()}`}>Alterar</button> : null}
            </div>
          ))}
        </dl>
        <Barcode code={code} />
      </div>
      {stamp ? <span className="px-stamp">{stamp}</span> : null}
    </section>
  );
}

/** Código de barras só de enfeite: muda junto com o CEP digitado. */
function Barcode({ code }: { code: string }) {
  let seed = 7;
  let y = 0;
  const bars: { y: number; h: number }[] = [];
  for (let i = 0; y < 150; i++) {
    seed = (seed * 31 + Number(code[i % 8] ?? 3) * 17 + i * 5) % 101;
    const h = 1.4 + (seed % 4) * 1.3;
    bars.push({ y, h });
    y += h + 1.6 + (seed % 3) * 1.2;
  }
  return (
    <div className="px-code" aria-hidden="true">
      <svg viewBox="0 0 58 150" preserveAspectRatio="none">{bars.map((b) => <rect key={b.y} y={b.y} width="58" height={b.h} />)}</svg>
      <span>{code.length === 8 ? `${code.slice(0, 5)}-${code.slice(5)}` : '00000-000'}</span>
    </div>
  );
}

/** Avisos da loja em uma linha só: o tempo da oferta fica fixo e os outros se revezam. */
export function News({ perks, shipping, timer }: { perks: CheckoutPerks; shipping: ShippingSetup; timer: BarTimer | null }) {
  const items = [
    perks.notice ? { icon: 'tag', text: perks.notice } : null,
    perks.pixPercent ? { icon: 'pix', text: `${perks.pixPercent}% de desconto no Pix` } : null,
    shipping.methods.every((m) => !m.cents) ? { icon: 'truck', text: 'Frete grátis neste pedido' } : shipping.freeFromCents !== null ? { icon: 'truck', text: `Frete grátis acima de ${brl(shipping.freeFromCents)}` } : null,
    perks.gift ? { icon: 'gift', text: `${perks.gift.title} de brinde acima de ${brl(perks.gift.fromCents)}` } : null,
  ].filter((x): x is { icon: IconName; text: string } => !!x);
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (items.length < 2) return;
    const t = setInterval(() => setAt((i) => i + 1), 4200);
    return () => clearInterval(t);
  }, [items.length]);
  return (
    <>
      <div className="px-news">
        {items.length ? <span className="px-news-items">{items.map((x, i) => <span key={x.icon} className={i === at % items.length ? 'on' : ''}><Icon name={x.icon} size={18} />{x.text}</span>)}</span> : <span><Icon name="shield" size={18} />Pagamento seguro</span>}
        {timer ? <Clock timer={timer} /> : items.length ? <span><Icon name="shield" size={18} />Pagamento seguro</span> : null}
      </div>
      {timer ? <Drain timer={timer} /> : null}
    </>
  );
}

function Clock({ timer }: { timer: BarTimer }) {
  const left = useCountdown(timer.storage, timer.minutes);
  return <span role="timer">{left === 0 ? 'A oferta está terminando' : timer.text || 'Oferta por tempo limitado'} <b>{clock(left ?? timer.minutes * 60)}</b></span>;
}

function Drain({ timer }: { timer: BarTimer }) {
  const left = useCountdown(timer.storage, timer.minutes) ?? timer.minutes * 60;
  return <div className="px-drain" aria-hidden="true"><i style={{ width: `${Math.min(100, (left / (timer.minutes * 60)) * 100)}%`, background: timer.bg || undefined }} /></div>;
}

/** Rodapé da loja. O CNPJ só aparece para quem tem empresa; o CPF do vendedor nunca aparece. */
export function PhysicalFooter({ seller, cnpj, email, whatsapp }: { seller: string; cnpj: string | null; email: string | null; whatsapp: string | null }) {
  return (
    <footer className="px-foot">
      <div>
        <span>{seller}</span>
        {cnpj ? <span>CNPJ {cnpj}</span> : null}
        {email ? <span><a href={`mailto:${email}`}>{email}</a></span> : null}
        {whatsapp ? <span><a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noopener noreferrer">WhatsApp da loja</a></span> : null}
      </div>
      <p><Icon name="lock" size={14} /> Conexão criptografada. Pix processado por Athenys Pay.</p>
    </footer>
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

export function PixPanel({ pix, onBack, onPaid, fixed = false }: { pix: PixOrder; onBack: () => void; onPaid: () => void; fixed?: boolean }) {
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
      <section className="px-pix">
        <h2>Este Pix venceu</h2>
        <p>O código passou do prazo antes do pagamento. É só gerar outro.</p>
        <button type="button" className="ck-submit" onClick={onBack}>Gerar um novo Pix</button>
      </section>
    );
  }
  return (
    <section className="px-pix">
      <header>
        <div><h2>Agora é só pagar</h2><p>Quando o Pix cair, a loja prepara o envio.</p></div>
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
      {fixed ? null : <button type="button" className="ck-link" onClick={onBack}>Alterar o pedido</button>}
    </section>
  );
}
