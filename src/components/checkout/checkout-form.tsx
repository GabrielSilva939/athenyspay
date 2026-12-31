'use client';

import { useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from 'react';
import { AddressFields } from '@/components/address-fields';
import type { BarTimer } from '@/lib/checkout-layout';
import type { CheckoutItem } from '@/lib/checkout-api';
import { isValidDocument } from '@/lib/document';
import { ASK_ALL, hideDocument, hidePhone, type Ask, type Handoff } from '@/lib/handoff';
import { maskZip } from '@/lib/viacep';
import type { CheckoutPerks, OrderChoice, PhysicalOffer, PixOrder } from '@/lib/physical';
import { PhysicalCheckout } from './physical-checkout';
import { ExitPopup, brl, clock, maskDocument, maskPhone, useCountdown, useCoupon, type PreviewCoupon } from './shared';
import { TrackingFields } from './tracking-fields';

export type CheckoutBump = { id: string; title: string; description: string | null; amountCents: number; photo?: string | null };
export type CheckoutTestimonial = { name: string; text: string };

export type TransparentActions = {
  pay: (formData: FormData) => Promise<{ pix: PixOrder } | { error: string }>;
  resume: (paymentId: string) => Promise<{ pix: PixOrder | null; paid: boolean }>;
};

export interface CheckoutProps {
  linkId: string;
  accent: string;
  title: string;
  description: string | null;
  message: string | null;
  imageUrl: string | null;
  priceCents: number;
  kind: 'digital' | 'physical' | null;
  soldOut: boolean;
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
  /** Sem ela, o checkout não tem campo de cupom. */
  previewCoupon?: PreviewCoupon;
  /** Produto físico: fotos, variações e frete. Com ele, o checkout é o de 3 etapas com o Pix na própria página. */
  physical?: PhysicalOffer | null;
  /** Produto físico: barra de aviso, desconto no Pix e brinde. */
  perks?: CheckoutPerks;
  timer?: BarTimer | null;
  /** Produto físico: o que a loja montou acima e abaixo do pedido, e o rodapé. */
  top?: ReactNode;
  bottom?: ReactNode;
  footer?: ReactNode;
  /** Cor, tamanho e quantidade que o comprador já escolheu na loja. */
  choice?: OrderChoice;
  /** O que o comprador já preencheu na loja: o checkout só pergunta o resto. */
  given?: Handoff | null;
  /** Pedido enviado pela loja na API: os produtos e o desconto já vêm fechados. */
  order?: { items: CheckoutItem[]; discountCents: number };
  /** O que a Athenys pode perguntar. Grupo que a loja já pediu não aparece nem pode ser alterado aqui. */
  ask?: Ask;
  /** CPF e celular que a loja já pediu, com parte dos números escondida. Os números inteiros não vão para o navegador. */
  seen?: { phone: string; document: string };
  /** Nome da loja, no caminhão da animação. */
  brandName?: string;
  brandLogo?: string | null;
  /** Site ou página de vendas da loja, no botão "Voltar para a loja". */
  storeUrl?: string | null;
  /** Só no checkout publicado: sem estas ações (prévia do painel), nada é cobrado. */
  transparent?: TransparentActions;
}

/** Checkout Athenys. Produto físico tem o próprio, com fotos, variações, frete e Pix na mesma página. */
export function CheckoutForm(props: CheckoutProps) {
  return props.physical ? <PhysicalCheckout {...props} physical={props.physical} /> : <StandardCheckout {...props} />;
}

/** Dados do comprador e pagamento, com o resumo do pedido ao lado. */
function StandardCheckout(props: CheckoutProps) {
  const [selected, setSelected] = useState<string[]>([]);
  const coupon = useCoupon(props.previewCoupon, selected);
  const { applied } = coupon;
  const buyer = props.given?.buyer;
  const [phone, setPhone] = useState(() => maskPhone(buyer?.phone ?? ''));
  const [doc, setDoc] = useState(() => maskDocument(buyer?.document ?? ''));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const errorRef = useRef<HTMLDivElement>(null);
  const docRef = useRef<HTMLInputElement>(null);
  // CPF com número errado é avisado no campo, antes de tentar gerar o Pix.
  useEffect(() => { docRef.current?.setCustomValidity(props.requireDocument && doc && !isValidDocument(doc) ? 'Confira o CPF: tem número errado.' : ''); }, [doc, props.requireDocument]);

  const askAddress = !!props.needsAddress;
  const bumpTotal = props.bumps.filter((b) => selected.includes(b.id)).reduce((s, b) => s + b.amountCents, 0);
  const subtotal = props.priceCents + bumpTotal;
  const discount = applied ? Math.min(applied.discountCents, subtotal - 100) : 0;
  const storeOff = props.order?.discountCents ?? 0;
  const total = subtotal - discount - storeOff;
  const ask = props.ask ?? ASK_ALL;
  const asks = ask.customer || ask.document;
  // O que a página da loja já perguntou não é perguntado de novo: aparece resumido, e o comprador só preenche o que faltar.
  const [editing, setEditing] = useState(false);
  const from = editing || props.ask ? null : buyer;
  const has = {
    name: (from?.name.length ?? 0) >= 2,
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from?.email ?? ''),
    phone: !!from && (from.phone.length >= 10 || !(props.requirePhone || askAddress)),
    document: !!from && (isValidDocument(from.document) || !(props.requireDocument || from.document)),
    address: !!from && from.zip.length === 8 && !!(from.street && from.number && from.district && from.city && from.state),
  };
  const known = has.name || has.email;
  const showAddress = askAddress && !has.address;

  function toggleBump(id: string) {
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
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
        // Um dado que veio da loja pode ser o motivo: os campos abrem para o comprador corrigir.
        setEditing(true);
        requestAnimationFrame(() => errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
      }
    });
  }

  const steps = useMemo(() => ['Seus dados', ...(showAddress ? ['Entrega'] : []), 'Pagamento'], [showAddress]);

  return (
    <div className="ck-grid">
      <aside className="ck-summary" aria-label="Resumo do pedido">
        <div className="ck-card">
          <div className="ck-product">
            {props.imageUrl ? <img src={props.imageUrl} alt="" className="ck-thumb" /> : <div className="ck-thumb ck-thumb-empty" aria-hidden="true">{props.title.slice(0, 1).toUpperCase()}</div>}
            <div style={{ minWidth: 0 }}>
              <div className="ck-kicker">{props.kind === 'digital' ? 'Produto digital' : 'Pedido'}</div>
              <h1 className="ck-title">{props.title}</h1>
              <div className="ck-price">{brl(props.priceCents)}</div>
            </div>
          </div>
          {props.description ? <p className="ck-desc">{props.description}</p> : null}
          {props.message ? <p className="ck-desc ck-note">{props.message}</p> : null}

          <dl className="ck-lines">
            {(props.order?.items ?? [{ name: props.title, details: null, cents: props.priceCents, quantity: 1 }]).map((i, n) => (
              <div key={n}><dt>{i.quantity > 1 ? `${i.quantity}x ` : ''}{i.name}{i.details ? ` (${i.details})` : ''}</dt><dd>{brl(i.cents * i.quantity)}</dd></div>
            ))}
            {props.bumps.filter((b) => selected.includes(b.id)).map((b) => (
              <div key={b.id}><dt>{b.title}</dt><dd>{brl(b.amountCents)}</dd></div>
            ))}
            {storeOff ? <div className="ck-discount"><dt>Desconto</dt><dd>-{brl(storeOff)}</dd></div> : null}
            {discount ? <div className="ck-discount"><dt>Cupom {applied?.code}</dt><dd>-{brl(discount)}</dd></div> : null}
            <div className="ck-total"><dt>Total</dt><dd>{brl(total)}</dd></div>
          </dl>

          {props.salesCount ? (
            <div className="ck-proof"><span className="ck-dot" aria-hidden="true" /> {props.salesCount} {props.salesCount === 1 ? 'pessoa comprou' : 'pessoas compraram'} nas últimas 24 horas</div>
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
          {asks ? null : <p className="ck-known"><b>{buyer?.name}</b>{[buyer?.email, props.seen?.phone].filter(Boolean).join(' · ')}{props.seen?.document ? <span>{props.seen.document.length > 14 ? 'CNPJ' : 'CPF'} {props.seen.document}</span> : null}</p>}
          {known ? (
            <div className="ck-known ck-came">
              <p><b>{from?.name || from?.email}</b>{[from?.name && has.email ? from.email : '', hidePhone(from?.phone ?? '')].filter(Boolean).join(' · ')}{has.document && from?.document ? <span>{from.document.length > 11 ? 'CNPJ' : 'CPF'} {hideDocument(from.document)}</span> : null}{askAddress && has.address ? <span>{from?.street}, {from?.number}, {from?.city} - {from?.state}</span> : null}</p>
              <button type="button" onClick={() => setEditing(true)}>Alterar</button>
            </div>
          ) : null}
          {ask.customer ? (<>
          {has.name ? <input type="hidden" name="name" value={from!.name} /> : <label>Nome completo<input name="name" required minLength={2} maxLength={120} autoComplete="name" placeholder="Como está no documento" defaultValue={buyer?.name} /></label>}
          {has.email ? <><input type="hidden" name="email" value={from!.email} /><input type="hidden" name="emailConfirm" value={from!.email} /></> : <label>E-mail<input name="email" type="email" required autoComplete="email" placeholder="voce@email.com" defaultValue={buyer?.email} /></label>}
          {props.confirmEmail && !has.email ? (
            <label>Confirme o e-mail<input name="emailConfirm" type="email" required autoComplete="off" placeholder="Digite o e-mail de novo" onPaste={(e) => e.preventDefault()} /></label>
          ) : null}
          </>) : null}
          {asks ? <div className={has.phone && has.document ? undefined : 'form-row'}>
            {has.phone ? <input type="hidden" name="phone" value={phone} /> : ask.customer ? <label>
              Celular{props.requirePhone || askAddress ? '' : ' (opcional)'}
              <input name="phone" inputMode="tel" autoComplete="tel" required={props.requirePhone || askAddress} value={phone} onChange={(e) => setPhone(maskPhone(e.target.value))} placeholder="(11) 90000-0000" />
            </label> : null}
            {has.document ? <input type="hidden" name="document" value={doc} /> : ask.document ? <label>
              CPF{props.requireDocument ? '' : ' (opcional)'}
              <input ref={docRef} name="document" inputMode="numeric" required={props.requireDocument} value={doc} onChange={(e) => setDoc(maskDocument(e.target.value))} placeholder="000.000.000-00" />
            </label> : null}
          </div> : null}
        </section>

        {askAddress && has.address ? (
          <>{(['zip', 'street', 'number', 'complement', 'district', 'city', 'state'] as const).map((k) => <input key={k} type="hidden" name={k} value={from![k]} />)}</>
        ) : showAddress ? (
          <section className="ck-card">
            <h2 className="ck-h"><span>2</span> Entrega</h2>
            <AddressFields defaults={{ ...buyer, zip: maskZip(buyer?.zip ?? '') }} />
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
            <label key={b.id} className={`ck-bump b-${props.bumpStyle ?? 'destaque'}${b.photo ? ' pic' : ''}${selected.includes(b.id) ? ' on' : ''}`}>
              <input type="checkbox" name="bump" value={b.id} checked={selected.includes(b.id)} onChange={() => toggleBump(b.id)} />
              <span className="ck-bump-tag">Oferta especial</span>
              {b.photo ? <img className="ck-bump-photo" src={b.photo} alt="" loading="lazy" /> : null}
              <span className="ck-bump-body">
                <strong>Sim, eu quero {b.title}</strong>
                {b.description ? <span className="small muted">{b.description}</span> : null}
              </span>
              <span className="ck-bump-price">+{brl(b.amountCents)}</span>
            </label>
          ))}

          {props.couponField === false ? null : (<>
          <div className="ck-coupon">
            <input aria-label="Cupom de desconto" maxLength={30} autoComplete="off" placeholder="Cupom de desconto" value={coupon.code} onChange={(e) => coupon.change(e.target.value)} />
            <button type="button" className="btn" onClick={coupon.apply} disabled={!coupon.code.trim() || coupon.checking}>{coupon.checking ? 'Conferindo…' : 'Aplicar'}</button>
          </div>
          </>)}
          {coupon.message ? <p className={`small ${applied ? 'ck-ok' : 'ck-err'}`} aria-live="polite">{coupon.message}</p> : null}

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

      {props.exitPopup ? <ExitPopup linkId={props.linkId} promo={props.exitPopup} onAccept={coupon.use} /> : null}
    </div>
  );
}

/** Contador de oferta. O prazo fica salvo no navegador para não reiniciar a cada visita. */
export function OfferTimer({ linkId, minutes, text }: { linkId: string; minutes: number; text: string | null }) {
  const left = useCountdown(`ath_timer_${linkId}`, minutes);
  if (left === null) return <div className="ck-timer" aria-hidden="true">&nbsp;</div>;
  return (
    <div className="ck-timer" role="timer">
      <span>{left > 0 ? text || 'Oferta por tempo limitado' : 'A oferta está terminando'}</span>
      <b>{clock(left)}</b>
    </div>
  );
}
