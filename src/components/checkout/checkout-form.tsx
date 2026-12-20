'use client';

import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { AddressFields } from '@/components/address-fields';
import { TrackingFields } from './tracking-fields';

export type CheckoutBump = { id: string; title: string; description: string | null; amountCents: number };
export type CheckoutTestimonial = { name: string; text: string };

export interface CheckoutProps {
  linkId: string;
  accent: string;
  title: string;
  description: string | null;
  message: string | null;
  imageUrl: string | null;
  priceCents: number;
  kind: 'digital' | 'physical' | null;
  shippingCents: number;
  soldOut: boolean;
  stockLeft: number | null;
  bumps: CheckoutBump[];
  guaranteeDays: number;
  testimonials: CheckoutTestimonial[];
  salesCount: number | null;
  requirePhone: boolean;
  requireDocument: boolean;
  pixMinutes: number;
  needsAddress?: boolean;
  confirmEmail?: boolean;
  couponField?: boolean;
  exitPopup?: { title: string; code: string } | null;
  bumpStyle?: 'destaque' | 'classico' | 'brasa' | 'bolha';
  pay: (formData: FormData) => Promise<{ error: string }>;
  previewCoupon: (code: string, bumpIds: string[]) => Promise<{ ok: true; code: string; discountCents: number; label: string } | { ok: false; error: string }>;
}

const brl = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function maskPhone(v: string) {
  const d = v.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 2) return d ? `(${d}` : '';
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

function maskDocument(v: string) {
  const d = v.replace(/\D/g, '').slice(0, 14);
  if (d.length <= 11) {
    return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
  }
  return d.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2');
}

/** Checkout Athenys: dados, entrega (produto físico) e pagamento, com resumo do pedido ao lado. */
export function CheckoutForm(props: CheckoutProps) {
  const [selected, setSelected] = useState<string[]>([]);
  const [coupon, setCoupon] = useState('');
  const [applied, setApplied] = useState<{ code: string; discountCents: number } | null>(null);
  const [couponMsg, setCouponMsg] = useState<string | null>(null);
  const [phone, setPhone] = useState('');
  const [doc, setDoc] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [checking, startCheck] = useTransition();
  const errorRef = useRef<HTMLDivElement>(null);

  const physical = props.kind === 'physical';
  const askAddress = physical || !!props.needsAddress;
  const [exitOpen, setExitOpen] = useState(false);

  // Promoção de saída: abre uma vez por visita quando o mouse sai pela parte de cima da página.
  useEffect(() => {
    const promo = props.exitPopup;
    if (!promo) return;
    const key = `ath_exit_${props.linkId}`;
    let shown = false;
    try {
      shown = sessionStorage.getItem(key) === '1';
    } catch {
      /* sem armazenamento */
    }
    if (shown) return;
    const open = () => {
      if (shown) return;
      shown = true;
      try {
        sessionStorage.setItem(key, '1');
      } catch {
        /* sem armazenamento */
      }
      setExitOpen(true);
    };
    const onLeave = (e: MouseEvent) => {
      if (e.clientY <= 0) open();
    };
    document.addEventListener('mouseout', onLeave);
    return () => document.removeEventListener('mouseout', onLeave);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function acceptExit() {
    const promo = props.exitPopup;
    setExitOpen(false);
    if (!promo) return;
    setCoupon(promo.code);
    startCheck(async () => {
      const r = await props.previewCoupon(promo.code, selected);
      if (r.ok) {
        setApplied({ code: r.code, discountCents: r.discountCents });
        setCouponMsg(`Cupom ${r.code} aplicado.`);
      } else setCouponMsg(r.error);
    });
  }
  const bumpTotal = props.bumps.filter((b) => selected.includes(b.id)).reduce((s, b) => s + b.amountCents, 0);
  const subtotal = props.priceCents + bumpTotal;
  const discount = applied ? Math.min(applied.discountCents, subtotal - 100) : 0;
  const shipping = physical ? props.shippingCents : 0;
  const total = subtotal - discount + shipping;

  // Ao mudar as ofertas, o desconto percentual muda: pede para aplicar de novo.
  const bumpKey = selected.join(',');
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    if (applied) {
      const code = applied.code;
      startCheck(async () => {
        const r = await props.previewCoupon(code, selected);
        if (r.ok) setApplied({ code: r.code, discountCents: r.discountCents });
        else {
          setApplied(null);
          setCouponMsg(r.error);
        }
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bumpKey]);

  function toggleBump(id: string) {
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  }

  function applyCoupon() {
    setCouponMsg(null);
    startCheck(async () => {
      const r = await props.previewCoupon(coupon, selected);
      if (r.ok) {
        setApplied({ code: r.code, discountCents: r.discountCents });
        setCouponMsg(`Cupom ${r.code} aplicado.`);
      } else {
        setApplied(null);
        setCouponMsg(r.error);
      }
    });
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    fd.set('coupon', applied?.code ?? '');
    start(async () => {
      const r = await props.pay(fd);
      if (r?.error) {
        setError(r.error);
        requestAnimationFrame(() => errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
      }
    });
  }

  const steps = useMemo(() => (askAddress ? ['Seus dados', 'Entrega', 'Pagamento'] : ['Seus dados', 'Pagamento']), [askAddress]);

  return (
    <div className="ck-grid">
      <aside className="ck-summary" aria-label="Resumo do pedido">
        <div className="ck-card">
          <div className="ck-product">
            {props.imageUrl ? <img src={props.imageUrl} alt="" className="ck-thumb" /> : <div className="ck-thumb ck-thumb-empty" aria-hidden="true">{props.title.slice(0, 1).toUpperCase()}</div>}
            <div style={{ minWidth: 0 }}>
              <div className="ck-kicker">{physical ? 'Produto físico' : props.kind === 'digital' ? 'Produto digital' : 'Pedido'}</div>
              <h1 className="ck-title">{props.title}</h1>
              <div className="ck-price">{brl(props.priceCents)}</div>
            </div>
          </div>
          {props.description ? <p className="ck-desc">{props.description}</p> : null}
          {props.message ? <p className="ck-desc ck-note">{props.message}</p> : null}

          <dl className="ck-lines">
            <div><dt>{props.title}</dt><dd>{brl(props.priceCents)}</dd></div>
            {props.bumps.filter((b) => selected.includes(b.id)).map((b) => (
              <div key={b.id}><dt>{b.title}</dt><dd>{brl(b.amountCents)}</dd></div>
            ))}
            {physical ? <div><dt>Frete</dt><dd>{shipping ? brl(shipping) : 'Grátis'}</dd></div> : null}
            {discount ? <div className="ck-discount"><dt>Cupom {applied?.code}</dt><dd>-{brl(discount)}</dd></div> : null}
            <div className="ck-total"><dt>Total</dt><dd>{brl(total)}</dd></div>
          </dl>

          {props.salesCount ? (
            <div className="ck-proof"><span className="ck-dot" aria-hidden="true" /> {props.salesCount} {props.salesCount === 1 ? 'pessoa comprou' : 'pessoas compraram'} nas últimas 24 horas</div>
          ) : null}
          {props.stockLeft !== null && props.stockLeft > 0 && props.stockLeft <= 10 ? (
            <div className="ck-proof ck-proof-warn">Restam só {props.stockLeft} {props.stockLeft === 1 ? 'unidade' : 'unidades'}</div>
          ) : null}
        </div>

        {props.guaranteeDays ? (
          <div className="ck-card ck-guarantee">
            <div className="ck-seal" aria-hidden="true"><b>{props.guaranteeDays}</b><span>dias</span></div>
            <div>
              <strong>Garantia de {props.guaranteeDays} dias</strong>
              <p>Se não ficar satisfeito, peça o reembolso dentro do prazo.</p>
            </div>
          </div>
        ) : null}

        {props.testimonials.length ? (
          <div className="ck-card">
            <div className="ck-kicker" style={{ marginBottom: 10 }}>Quem já comprou</div>
            {props.testimonials.map((t, i) => (
              <figure key={i} className="ck-quote">
                <blockquote>“{t.text}”</blockquote>
                <figcaption><span className="ck-stars" aria-label="5 estrelas">★★★★★</span> {t.name}</figcaption>
              </figure>
            ))}
          </div>
        ) : null}
      </aside>

      <form className="ck-main" onSubmit={submit} noValidate={false}>
        <TrackingFields linkId={props.linkId} />
        <ol className="ck-steps" aria-label="Etapas">
          {steps.map((s, i) => (
            <li key={s}><span>{i + 1}</span>{s}</li>
          ))}
        </ol>

        <section className="ck-card">
          <h2 className="ck-h"><span>1</span> Seus dados</h2>
          <label>Nome completo<input name="name" required minLength={2} maxLength={120} autoComplete="name" placeholder="Como está no documento" /></label>
          <label>E-mail<input name="email" type="email" required autoComplete="email" placeholder="voce@email.com" /></label>
          {props.confirmEmail ? (
            <label>Confirme o e-mail<input name="emailConfirm" type="email" required autoComplete="off" placeholder="Digite o e-mail de novo" onPaste={(e) => e.preventDefault()} /></label>
          ) : null}
          <div className="form-row">
            <label>
              Celular{props.requirePhone || askAddress ? '' : ' (opcional)'}
              <input name="phone" inputMode="tel" autoComplete="tel" required={props.requirePhone || askAddress} value={phone} onChange={(e) => setPhone(maskPhone(e.target.value))} placeholder="(11) 90000-0000" />
            </label>
            <label>
              CPF{props.requireDocument ? '' : ' (opcional)'}
              <input name="document" inputMode="numeric" required={props.requireDocument} value={doc} onChange={(e) => setDoc(maskDocument(e.target.value))} placeholder="000.000.000-00" />
            </label>
          </div>
        </section>

        {askAddress ? (
          <section className="ck-card">
            <h2 className="ck-h"><span>2</span> Entrega</h2>
            <AddressFields defaults={{}} />
            {physical ? <p className="small muted" style={{ margin: '12px 0 0' }}>Frete: <strong style={{ color: 'var(--text)' }}>{shipping ? brl(shipping) : 'grátis'}</strong></p> : null}
          </section>
        ) : null}

        <section className="ck-card">
          <h2 className="ck-h"><span>{steps.length}</span> Pagamento</h2>
          <div className="ck-methods" role="radiogroup" aria-label="Forma de pagamento">
            <label className="ck-method active">
              <input type="radio" name="method" value="pix" defaultChecked />
              <span className="ck-method-icon" aria-hidden="true">◆</span>
              <span><strong>Pix</strong><small>Aprovação na hora</small></span>
            </label>
            <div className="ck-method disabled" aria-disabled="true">
              <span className="ck-method-icon" aria-hidden="true">▭</span>
              <span><strong>Cartão</strong><small>Em breve</small></span>
            </div>
            <div className="ck-method disabled" aria-disabled="true">
              <span className="ck-method-icon" aria-hidden="true">≡</span>
              <span><strong>Boleto</strong><small>Em breve</small></span>
            </div>
          </div>
          <p className="ck-pix-note">Ao continuar, geramos o QR Code e o Pix copia e cola. O código vale {props.pixMinutes} minutos e a confirmação chega em segundos.</p>

          {props.bumps.map((b) => (
            <label key={b.id} className={`ck-bump b-${props.bumpStyle ?? 'destaque'}${selected.includes(b.id) ? ' on' : ''}`}>
              <input type="checkbox" name="bump" value={b.id} checked={selected.includes(b.id)} onChange={() => toggleBump(b.id)} />
              <span className="ck-bump-tag">Oferta especial</span>
              <span className="ck-bump-body">
                <strong>Sim, eu quero {b.title}</strong>
                {b.description ? <span className="small muted">{b.description}</span> : null}
              </span>
              <span className="ck-bump-price">+{brl(b.amountCents)}</span>
            </label>
          ))}

          {props.couponField === false ? null : (<>
          <div className="ck-coupon">
            <input aria-label="Cupom de desconto" maxLength={30} autoComplete="off" placeholder="Cupom de desconto" value={coupon} onChange={(e) => { setCoupon(e.target.value.toUpperCase()); if (applied) setApplied(null); }} />
            <button type="button" className="btn" onClick={applyCoupon} disabled={!coupon.trim() || checking}>{checking ? 'Conferindo…' : 'Aplicar'}</button>
          </div>
          </>)}
          {couponMsg ? <p className={`small ${applied ? 'ck-ok' : 'ck-err'}`} aria-live="polite">{couponMsg}</p> : null}

          {error ? <div ref={errorRef} className="alert-error" role="alert" style={{ marginTop: 14 }}>{error}</div> : null}

          <button className="ck-submit" type="submit" disabled={pending || props.soldOut}>
            {props.soldOut ? 'Produto esgotado' : pending ? 'Gerando seu Pix…' : <>Gerar Pix · {brl(total)}</>}
          </button>

          <ul className="ck-seals">
            <li>🔒 Pagamento seguro</li>
            <li>⚡ Confirmação imediata</li>
            <li>🛡 Dados protegidos</li>
          </ul>
        </section>
      </form>

      {exitOpen && props.exitPopup ? (
        <div className="ck-modal" role="dialog" aria-modal="true" aria-labelledby="ck-exit-title">
          <div className="ck-modal-box">
            <div className="ck-kicker">Antes de sair</div>
            <h2 id="ck-exit-title" className="ck-title">{props.exitPopup.title}</h2>
            <p className="ck-desc">Use o cupom <b className="mono">{props.exitPopup.code}</b> e garanta o desconto agora.</p>
            <button type="button" className="ck-submit" onClick={acceptExit}>Quero o desconto</button>
            <button type="button" className="ck-link" onClick={() => setExitOpen(false)}>Não, obrigado</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Contador de oferta. O prazo fica salvo no navegador para não reiniciar a cada visita. */
export function OfferTimer({ linkId, minutes, text }: { linkId: string; minutes: number; text: string | null }) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const key = `ath_timer_${linkId}`;
    let end = 0;
    try {
      end = Number(localStorage.getItem(key)) || 0;
      if (!end || end < Date.now() - 86_400_000) {
        end = Date.now() + minutes * 60_000;
        localStorage.setItem(key, String(end));
      }
    } catch {
      end = Date.now() + minutes * 60_000;
    }
    const tick = () => setLeft(Math.max(0, Math.round((end - Date.now()) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [linkId, minutes]);
  if (left === null) return <div className="ck-timer" aria-hidden="true">&nbsp;</div>;
  const mm = String(Math.floor(left / 60)).padStart(2, '0');
  const ss = String(left % 60).padStart(2, '0');
  return (
    <div className="ck-timer" role="timer">
      <span>{left > 0 ? text || 'Oferta por tempo limitado' : 'A oferta está terminando'}</span>
      <b>{mm}:{ss}</b>
    </div>
  );
}

/** Contagem regressiva até o Pix vencer. */
export function PixCountdown({ expiresAt }: { expiresAt: string }) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const end = new Date(expiresAt).getTime();
    const tick = () => setLeft(Math.max(0, Math.round((end - Date.now()) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [expiresAt]);
  if (left === null) return null;
  const mm = String(Math.floor(left / 60)).padStart(2, '0');
  const ss = String(left % 60).padStart(2, '0');
  return <span className="ck-countdown" role="timer">{mm}:{ss}</span>;
}
