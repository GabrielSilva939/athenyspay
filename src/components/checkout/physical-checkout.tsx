'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CopyButton } from '@/components/client-ui';
import { deadlineLabel, isOfferSoldOut, maxQuantity, quoteShipping, variantLabel, type PhysicalOffer, type PixOrder } from '@/lib/physical';
import { UF_LIST } from '@/lib/uf';
import { lookupCep, maskZip } from '@/lib/viacep';
import type { CheckoutProps } from './checkout-form';
import { ArrivalFilm, type ArrivalHandle } from './arrival-film';
import { DeliveryFilm, type FilmHandle } from './delivery-film';
import { Gallery } from './gallery';
import { PixCountdown } from './pix-countdown';
import { ExitPopup, brl, maskDocument, maskPhone, useCoupon } from './shared';
import { trackPurchase } from './track-purchase';
import { TrackingFields } from './tracking-fields';
import { TRUCK_LEAVE_MS, TRUCK_LOAD_MS, TruckScene } from './truck-scene';

const STEPS = ['Identificação', 'Entrega', 'Pagamento'] as const;
const EMPTY = { name: '', email: '', emailConfirm: '', phone: '', document: '', zip: '', street: '', number: '', complement: '', district: '', city: '', state: '' };
type Fields = typeof EMPTY;
type Errors = Partial<Record<keyof Fields | 'shipping', string>>;
type Phase = 'form' | 'loading' | 'leaving' | 'pix';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const digits = (v: string) => v.replace(/\D/g, '');
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Checkout de produto físico: resumo do pedido que veio da loja, 3 etapas e o Pix pago na mesma página. */
export function PhysicalCheckout(props: CheckoutProps & { physical: PhysicalOffer }) {
  const { physical: offer } = props;
  const [f, setF] = useState<Fields>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [step, setStep] = useState(0);
  const [cep, setCep] = useState<'idle' | 'searching' | 'found' | 'manual'>('idle');
  const [cepNote, setCepNote] = useState('');
  // A escolha vem da loja, no endereço. Na prévia do painel, mostra a primeira variação disponível.
  const [choice, setChoice] = useState<(string | null)[]>(() => props.choice?.values ?? offer.variants.find((v) => v.stock !== 0)?.label.split(' / ') ?? offer.options.map(() => null));
  // Link aberto sem a escolha da loja: só aí o comprador escolhe aqui.
  const [mustPick] = useState(() => choice.includes(null));
  const [pickError, setPickError] = useState('');
  const quantity = props.choice?.quantity ?? 1;
  const [filming, setFilming] = useState(false);
  const [methodId, setMethodId] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [phase, setPhase] = useState<Phase>('form');
  const [pix, setPix] = useState<PixOrder | null>(null);
  const [error, setError] = useState('');
  const form = useRef<HTMLFormElement>(null);
  const order = useRef<HTMLElement>(null);
  const film = useRef<FilmHandle>(null);
  const arrival = useRef<ArrivalHandle>(null);
  const zipAsked = useRef('');
  const store = `ath_pix_${props.linkId}`;

  const variant = choice.every((c): c is string => c !== null) && choice.length ? variantLabel(choice as string[]) : null;
  const picked = variant !== null || !offer.options.length;
  const max = maxQuantity(offer, variant);
  const soldOut = isOfferSoldOut(offer) || (picked && max === 0);
  const units = Math.max(1, Math.min(quantity, max || 1));
  const bumps = props.bumps.filter((b) => selected.includes(b.id));
  const coupon = useCoupon(props.previewCoupon, selected, units);
  const products = props.priceCents * units;
  const subtotal = products + bumps.reduce((s, b) => s + b.amountCents, 0);
  const discount = coupon.applied ? Math.min(coupon.applied.discountCents, subtotal - 100) : 0;
  const methods = quoteShipping(offer.shipping, subtotal);
  const method = methods.find((m) => m.id === methodId) ?? methods[0];
  const total = subtotal - discount + method.cents;
  const free = offer.shipping.freeFromCents;
  const stockLeft = picked ? Math.min(offer.stock ?? Infinity, offer.variants.find((v) => v.label === variant)?.stock ?? Infinity) : Infinity;
  const cover = choice.map((c, i) => offer.options[i].values.find((v) => v.label === c)?.photo).find(Boolean) ?? null;
  const locked = phase !== 'form';
  // Primeiro a foto da cor escolhida e as do produto; por último as das outras cores, com o nome delas.
  const others = new Map(offer.options.flatMap((o, i) => o.values.flatMap((v) => (v.label !== choice[i] && v.photo && v.photo !== cover ? [[v.photo, `${o.name} ${v.label}`] as const] : []))));
  const photos = cover ? [cover, ...offer.photos.filter((p) => p !== cover && !others.has(p))] : offer.photos;
  const gallery = [...photos.map((src) => ({ src, other: null })), ...(cover ? [...others].map(([src, other]) => ({ src, other })) : [])];
  const thumb = photos[0] ?? null;
  const place = f.city.trim() || 'sua casa';
  const transparent = props.transparent;

  // Quem recarrega a página com um Pix em aberto volta direto para ele.
  useEffect(() => {
    if (!transparent) return;
    let id: string | null = null;
    try {
      id = sessionStorage.getItem(store);
    } catch {
      /* sem armazenamento */
    }
    if (!id) return;
    void transparent.resume(id).then((r) => {
      if (r.pix) {
        setPix(r.pix);
        setPhase('pix');
      } else remember(null);
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function remember(id: string | null) {
    try {
      if (id) sessionStorage.setItem(store, id);
      else sessionStorage.removeItem(store);
    } catch {
      /* sem armazenamento */
    }
  }

  // Com o endereço pronto, a cena do caminhão é montada enquanto o comprador confere o pagamento.
  useEffect(() => {
    if (!transparent || step !== 2 || calm()) return;
    const css = getComputedStyle(form.current!);
    const input = {
      brand: props.brandName ?? '',
      logo: props.brandLogo ?? null,
      accent: css.getPropertyValue('--ck-accent').trim(),
      onAccent: css.getPropertyValue('--ck-on').trim() || '#0a0a0b',
      to: f.name.trim().split(/\s+/)[0],
      place: [f.city.trim(), f.state].filter(Boolean).join(', '),
      photo: thumb,
      initial: props.title.slice(0, 1).toUpperCase(),
    };
    // Espera a etapa terminar de abrir.
    const t = setTimeout(() => film.current?.prepare(input), 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, thumb]);

  // Com o Pix na tela, o mapa da rota é montado enquanto o comprador paga.
  useEffect(() => {
    const route = pix?.route;
    if (phase !== 'pix' || calm() || !route?.to) return;
    const css = getComputedStyle(form.current!);
    const input = {
      brand: props.brandName ?? '',
      logo: props.brandLogo ?? null,
      accent: css.getPropertyValue('--ck-accent').trim(),
      onAccent: css.getPropertyValue('--ck-on').trim() || '#0a0a0b',
      from: route.from,
      to: route.to,
      photo: thumb,
      initial: props.title.slice(0, 1).toUpperCase(),
    };
    const t = setTimeout(() => arrival.current?.prepare(input), 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  function paid() {
    if (!pix) return;
    remember(null);
    trackPurchase(pix.id, pix.amountCents);
    arrival.current?.play();
  }

  function set(patch: Partial<Fields>) {
    setF((old) => ({ ...old, ...patch }));
    setErrors((old) => Object.fromEntries(Object.entries(old).filter(([k]) => !(k in patch))));
  }

  async function changeZip(value: string) {
    const zip = maskZip(value);
    set({ zip });
    const d = digits(zip);
    if (d.length !== 8) {
      zipAsked.current = '';
      return;
    }
    if (zipAsked.current === d) return;
    zipAsked.current = d;
    setCep('searching');
    setCepNote('');
    const found = await lookupCep(d).catch(() => undefined);
    if (zipAsked.current !== d) return;
    if (!found) {
      setCep('manual');
      setCepNote(found === null ? 'Não achamos este CEP. Confira o número ou preencha o endereço.' : 'A busca do CEP não respondeu. Preencha o endereço.');
      return;
    }
    set(found);
    // CEP geral de cidade pequena vem sem rua ou bairro: a pessoa completa.
    const whole = !!(found.street && found.district);
    setCep(whole ? 'found' : 'manual');
    if (whole) requestAnimationFrame(() => form.current?.querySelector<HTMLInputElement>('[name=number]')?.focus());
  }

  function check(which: number): Errors {
    const e: Errors = {};
    if (which === 0) {
      if (f.name.trim().length < 3) e.name = 'Digite o seu nome completo.';
      if (!/^\S+@\S+\.\S{2,}$/.test(f.email.trim())) e.email = 'Confira o e-mail.';
      if (props.confirmEmail && f.emailConfirm.trim().toLowerCase() !== f.email.trim().toLowerCase()) e.emailConfirm = 'Os e-mails não são iguais.';
      if (digits(f.phone).length < 10) e.phone = 'Digite o celular com DDD.';
      const doc = digits(f.document).length;
      if ((props.requireDocument || doc) && doc !== 11 && doc !== 14) e.document = 'Confira o CPF ou CNPJ.';
    }
    if (which === 1) {
      if (digits(f.zip).length !== 8) e.zip = 'Digite os 8 números do CEP.';
      if (!f.street.trim()) e.street = 'Digite a rua.';
      if (!f.number.trim()) e.number = 'Digite o número.';
      if (!f.district.trim()) e.district = 'Digite o bairro.';
      if (!f.city.trim()) e.city = 'Digite a cidade.';
      if (!UF_LIST.includes(f.state)) e.state = 'Escolha a UF.';
    }
    return e;
  }

  function goTo(i: number) {
    setStep(i);
    // Espera a etapa abrir para rolar até ela.
    setTimeout(() => form.current?.querySelector(`[data-step="${i}"]`)?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'nearest' }), 360);
  }

  function needPick(): boolean {
    if (picked) return false;
    const i = choice.indexOf(null);
    setPickError(`Escolha: ${offer.options[i].name}`);
    order.current?.querySelector('.px-options')?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'center' });
    return true;
  }

  function next() {
    if (needPick()) return;
    const e = check(step);
    setErrors(e);
    const first = Object.keys(e)[0];
    if (first) {
      requestAnimationFrame(() => form.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus());
      return;
    }
    goTo(step + 1);
  }

  async function submit(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (phase !== 'form') return;
    if (step < 2) return next();
    if (needPick()) return;
    for (const i of [0, 1]) {
      const e = check(i);
      if (Object.keys(e).length) {
        setErrors(e);
        return goTo(i);
      }
    }
    if (!transparent) return;
    const fd = new FormData(ev.currentTarget);
    fd.set('coupon', coupon.applied?.code ?? '');
    setError('');
    setPhase('loading');
    setFilming(true);
    const paying = transparent.pay(fd).catch(() => ({ error: 'A conexão falhou. Confira a internet e tente de novo.' }));
    const pic = order.current?.querySelector('.px-poster')?.getBoundingClientRect() ?? null;
    const cinema = calm() ? false : ((await film.current?.play(pic)) ?? false);
    setFilming(cinema);
    if (!cinema) requestAnimationFrame(() => form.current?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' }));
    const [r] = await Promise.all([paying, wait(cinema || calm() ? 0 : TRUCK_LOAD_MS)]);
    if ('error' in r) {
      film.current?.close();
      setFilming(false);
      setError(r.error);
      setPhase('form');
      return;
    }
    remember(r.pix.id);
    setPix(r.pix);
    if (cinema) {
      await film.current?.leave();
      setPhase('pix');
      // O Pix já está no lugar quando a claridade abaixa.
      requestAnimationFrame(() => {
        form.current?.scrollIntoView({ block: 'start' });
        film.current?.close();
        setFilming(false);
      });
      return;
    }
    if (!calm()) {
      setPhase('leaving');
      await wait(TRUCK_LEAVE_MS);
    }
    setPhase('pix');
  }

  function backToForm() {
    remember(null);
    setPix(null);
    setPhase('form');
    // Depois de recarregar, os dados não estão mais na tela: volta para a primeira etapa que falta.
    goTo([0, 1].find((i) => Object.keys(check(i)).length) ?? 2);
  }

  /** O valor está esgotado em todas as combinações possíveis com o que já foi escolhido. */
  function gone(option: number, label: string) {
    const fits = offer.variants.filter((v) => {
      const parts = v.label.split(' / ');
      return parts[option] === label && choice.every((c, i) => i === option || c === null || parts[i] === c);
    });
    return fits.length > 0 && fits.every((v) => v.stock === 0);
  }

  const totals = (
    <>
      {bumps.length || discount || units > 1 || subtotal !== total ? <div><dt>Produtos</dt><dd>{brl(subtotal)}</dd></div> : null}
      <div><dt>Frete<small>{[method.name, deadlineLabel(method)].filter(Boolean).join(' · ')}</small></dt><dd className={method.cents ? '' : 'free'}>{method.cents ? brl(method.cents) : 'Grátis'}</dd></div>
      {discount ? <div className="ck-discount"><dt>Cupom {coupon.applied?.code}</dt><dd>-{brl(discount)}</dd></div> : null}
      <div className="px-total"><dt>Total</dt><dd><Ticker cents={total} /></dd></div>
    </>
  );
  const couponBox = props.couponField === false || locked ? null : (
    <div className="px-coupon">
      <div className="ck-coupon">
        <input
          aria-label="Cupom de desconto"
          maxLength={30}
          autoComplete="off"
          placeholder="Cupom de desconto"
          value={coupon.code}
          onChange={(e) => coupon.change(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            if (coupon.code.trim()) coupon.apply();
          }}
        />
        <button type="button" className="btn" onClick={coupon.apply} disabled={!coupon.code.trim() || coupon.checking}>{coupon.checking ? 'Conferindo…' : 'Aplicar'}</button>
      </div>
      {coupon.message ? <p className={`small ${coupon.applied ? 'ck-ok' : 'ck-err'}`} aria-live="polite">{coupon.message}</p> : null}
    </div>
  );

  return (
    <div className="px">
      <Ambient photo={thumb} />
      <div className="px-grid">
        <form className="px-form" ref={form} onSubmit={submit} noValidate>
          <TrackingFields linkId={props.linkId} />
          <input type="hidden" name="quantity" value={units} />
          {choice.map((c, i) => <input key={i} type="hidden" name="option" value={c ?? ''} />)}

          <Progress at={phase === 'form' ? step : phase === 'pix' ? 3 : 2} />

          {(phase === 'loading' || phase === 'leaving') && !filming ? <TruckScene phase={phase} brand={props.brandName ?? ''} photo={thumb} /> : null}
          {phase === 'pix' && pix ? <PixPanel pix={pix} onBack={backToForm} onPaid={paid} /> : null}

          <div hidden={phase !== 'form' && !(filming && phase === 'loading')} className="px-steps">
            <Step i={0} at={step} onEdit={goTo} done={<>{f.name}<br />{f.email} · {f.phone}</>} hint="Para enviar o pedido e avisar você de cada passo.">
              <Field label="Nome completo" error={errors.name}><input name="name" autoComplete="name" maxLength={120} value={f.name} onChange={(e) => set({ name: e.target.value })} /></Field>
              <Field label="E-mail" error={errors.email}><input name="email" type="email" autoComplete="email" maxLength={160} value={f.email} onChange={(e) => set({ email: e.target.value })} /></Field>
              {props.confirmEmail ? <Field label="Confirme o e-mail" error={errors.emailConfirm}><input name="emailConfirm" type="email" autoComplete="off" value={f.emailConfirm} onPaste={(e) => e.preventDefault()} onChange={(e) => set({ emailConfirm: e.target.value })} /></Field> : null}
              <div className="px-pair">
                <Field label="Celular / WhatsApp" error={errors.phone}><input name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="(11) 90000-0000" value={f.phone} onChange={(e) => set({ phone: maskPhone(e.target.value) })} /></Field>
                <Field label={`CPF ou CNPJ${props.requireDocument ? '' : ' (opcional)'}`} error={errors.document}><input name="document" inputMode="numeric" autoComplete="off" value={f.document} onChange={(e) => set({ document: maskDocument(e.target.value) })} /></Field>
              </div>
              <button type="submit" className="ck-submit" disabled={soldOut}>Ir para entrega</button>
            </Step>

            <Step i={1} at={step} onEdit={goTo} done={<>{f.street}, {f.number}{f.complement ? `, ${f.complement}` : ''} · {f.city}/{f.state}<br />{method.name}{method.cents ? ` · ${brl(method.cents)}` : ' · Grátis'}</>} hint="Onde você quer receber?">
              <Field label="CEP" error={errors.zip}>
                <input name="zip" inputMode="numeric" autoComplete="postal-code" placeholder="00000-000" maxLength={9} value={f.zip} onChange={(e) => void changeZip(e.target.value)} />
              </Field>
              {cep === 'searching' ? <p className="px-note" role="status"><i className="px-spin" aria-hidden="true" /> Buscando o endereço…</p> : null}
              {cepNote ? <p className="px-note" role="status">{cepNote}</p> : null}
              {cep === 'found' ? (
                <div className="px-address">
                  <span><b>{f.street}</b>{f.district} · {f.city}/{f.state}</span>
                  <button type="button" className="ck-link" onClick={() => setCep('manual')}>Corrigir</button>
                  {(['street', 'district', 'city', 'state'] as const).map((k) => <input key={k} type="hidden" name={k} value={f[k]} />)}
                </div>
              ) : null}
              {cep === 'manual' ? (
                <>
                  <Field label="Rua" error={errors.street}><input name="street" autoComplete="address-line1" maxLength={120} value={f.street} onChange={(e) => set({ street: e.target.value })} /></Field>
                  <Field label="Bairro" error={errors.district}><input name="district" maxLength={80} value={f.district} onChange={(e) => set({ district: e.target.value })} /></Field>
                  <div className="px-pair wide">
                    <Field label="Cidade" error={errors.city}><input name="city" autoComplete="address-level2" maxLength={80} value={f.city} onChange={(e) => set({ city: e.target.value })} /></Field>
                    <Field label="UF" error={errors.state}>
                      <select name="state" autoComplete="address-level1" value={f.state} onChange={(e) => set({ state: e.target.value })}>
                        <option value="">UF</option>
                        {UF_LIST.map((uf) => <option key={uf}>{uf}</option>)}
                      </select>
                    </Field>
                  </div>
                </>
              ) : null}
              {cep === 'found' || cep === 'manual' ? (
                <>
                  <div className="px-pair">
                    <Field label="Número" error={errors.number}><input name="number" maxLength={12} value={f.number} onChange={(e) => set({ number: e.target.value })} /></Field>
                    <Field label="Complemento (opcional)"><input name="complement" maxLength={60} placeholder="Apto, bloco" value={f.complement} onChange={(e) => set({ complement: e.target.value })} /></Field>
                  </div>
                  <fieldset className="px-methods">
                    <legend>Entrega</legend>
                    {methods.map((m) => (
                      <label key={m.id} className={m.id === method.id ? 'on' : ''}>
                        <input type="radio" name="shippingMethod" value={m.id} checked={m.id === method.id} onChange={() => setMethodId(m.id)} />
                        <span><strong>{m.name}</strong>{deadlineLabel(m) ? <small>{deadlineLabel(m)} depois do pagamento</small> : null}</span>
                        <b className={m.cents ? '' : 'free'}>{m.cents ? brl(m.cents) : 'Grátis'}</b>
                      </label>
                    ))}
                  </fieldset>
                </>
              ) : null}
              <button type="submit" className="ck-submit" disabled={cep === 'searching'}>Ir para pagamento</button>
            </Step>

            <Step i={2} at={step} onEdit={goTo} hint="Pague com Pix. A confirmação chega em segundos.">
              <div className="px-pay">
                <PixMark />
                <span><strong>Pix</strong><small>O código vale {props.pixMinutes} minutos</small></span>
                <i aria-hidden="true">✓</i>
              </div>
              {props.bumps.map((b) => (
                <label key={b.id} className={`ck-bump b-${props.bumpStyle ?? 'destaque'}${b.photo ? ' pic' : ''}${selected.includes(b.id) ? ' on' : ''}`}>
                  <input type="checkbox" name="bump" value={b.id} checked={selected.includes(b.id)} onChange={() => setSelected((s) => (s.includes(b.id) ? s.filter((x) => x !== b.id) : [...s, b.id]))} />
                  <span className="ck-bump-tag">Oferta especial</span>
                  {b.photo ? <img className="ck-bump-photo" src={b.photo} alt="" loading="lazy" /> : null}
                  <span className="ck-bump-body"><strong>Sim, eu quero {b.title}</strong>{b.description ? <span className="small muted">{b.description}</span> : null}</span>
                  <span className="ck-bump-price">+{brl(b.amountCents)}</span>
                </label>
              ))}
              <div className="px-mobile">{couponBox}<dl className="px-lines">{totals}</dl></div>
              {error ? <div className="alert-error" role="alert">{error}</div> : null}
              <button type="submit" className="ck-submit px-go" disabled={soldOut || coupon.checking}>{soldOut ? 'Produto esgotado' : `Gerar Pix de ${brl(total)}`}</button>
              <p className="px-safe"><Lock /> Pagamento seguro. Seus dados são usados só nesta compra.</p>
            </Step>
          </div>
        </form>

        <aside className="px-side" aria-labelledby="px-order">
          <section className="px-order" ref={order}>
            <Gallery photos={gallery} title={props.title} chosen={choice.filter(Boolean).join(' · ')}>
              <h2 id="px-order">Resumo do seu pedido</h2>
              <div className="px-caption">
                <div><h1>{props.title}</h1><p>{[...choice.filter(Boolean), `${units} ${units === 1 ? 'unidade' : 'unidades'}`].join(' · ')}</p></div>
                <b>{brl(products)}</b>
              </div>
            </Gallery>
            {soldOut ? <p className="px-err">{variant && !isOfferSoldOut(offer) ? `${variant} está esgotado. Volte à loja e escolha outra opção.` : 'Produto esgotado.'}</p> : stockLeft > 0 && stockLeft <= 10 ? <p className="px-left">{stockLeft === 1 ? 'Última unidade' : `Restam ${stockLeft} unidades`}</p> : null}
            {mustPick ? (
              <div className="px-options">
                {offer.options.map((o, i) => (
                  <fieldset key={o.name} disabled={locked}>
                    <legend>{o.name}{choice[i] ? <b>{choice[i]}</b> : null}</legend>
                    <div className={o.values.some((v) => v.photo) ? 'pics' : ''}>
                      {o.values.map((v) => {
                        const out = gone(i, v.label);
                        return (
                          <button
                            key={v.label}
                            type="button"
                            className={`${choice[i] === v.label ? 'on' : ''}${out ? ' out' : ''}`}
                            aria-pressed={choice[i] === v.label}
                            disabled={out}
                            title={out ? 'Esgotado' : v.label}
                            onClick={() => { setChoice((c) => c.map((x, j) => (j === i ? v.label : x))); setPickError(''); }}
                          >
                            {v.photo ? <img src={v.photo} alt="" /> : null}<span>{v.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>
                ))}
                {pickError ? <p className="px-err" role="alert">{pickError}</p> : null}
              </div>
            ) : null}
            {props.salesCount ? <p className="px-sales"><span className="ck-dot" aria-hidden="true" /> {props.salesCount} {props.salesCount === 1 ? 'pessoa comprou' : 'pessoas compraram'} nas últimas 24 horas</p> : null}
            {props.message ? <p className="ck-note">{props.message}</p> : null}
          </section>

          <div className="ck-card">
            {bumps.map((b) => (
              <div className="px-item in" key={b.id}>
                <span className="px-item-pic">{b.photo ? <img src={b.photo} alt="" /> : '+'}</span>
                <span><strong>{b.title}</strong></span>
                <b>{brl(b.amountCents)}</b>
              </div>
            ))}
            {free !== null ? (
              <div className={`px-free${subtotal >= free ? ' ok' : ''}`}>
                <span>{subtotal >= free ? <><b>Frete grátis</b> liberado neste pedido</> : <>Faltam <b>{brl(free - subtotal)}</b> para o frete grátis</>}</span>
                <i><u style={{ width: `${Math.min(100, (subtotal / free) * 100)}%` }} /></i>
              </div>
            ) : null}
            {couponBox}
            <dl className="px-lines">{totals}</dl>
          </div>
          {props.guaranteeDays ? (
            <div className="ck-card ck-guarantee">
              <div className="ck-seal" aria-hidden="true"><b>{props.guaranteeDays}</b><span>dias</span></div>
              <div><strong>Garantia de {props.guaranteeDays} dias</strong><p>Se não ficar satisfeito, peça o reembolso dentro do prazo.</p></div>
            </div>
          ) : null}
          {props.testimonials.length ? (
            <div className="ck-card">
              <h2>Quem já comprou</h2>
              {props.testimonials.map((t, i) => (
                <figure key={i} className="ck-quote">
                  <span className="ck-stars" aria-label="5 estrelas">★★★★★</span>
                  <blockquote>{t.text}</blockquote>
                  <figcaption>{t.name}</figcaption>
                </figure>
              ))}
            </div>
          ) : null}
        </aside>
      </div>
      {transparent ? <DeliveryFilm handle={film} photo={thumb} place={place} theme={() => themeOf(form.current)} /> : null}
      {transparent ? <ArrivalFilm handle={arrival} order={pix} storeUrl={props.storeUrl ?? null} theme={() => themeOf(form.current)} /> : null}
      {props.exitPopup && !locked ? <ExitPopup linkId={props.linkId} promo={props.exitPopup} onAccept={coupon.use} /> : null}
    </div>
  );
}

/** Cores do checkout para a tela do filme, que fica fora da árvore da página. */
function themeOf(el: Element | null): React.CSSProperties {
  if (!el) return {};
  const css = getComputedStyle(el);
  return Object.fromEntries(['--bg', '--text', '--ck-accent', '--ck-on'].map((k) => [k, css.getPropertyValue(k)]));
}

/** Valor que conta até o novo total, em vez de trocar de repente. */
function Ticker({ cents }: { cents: number }) {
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

/** A cor da foto ilumina o fundo da página, como a luz de uma vitrine. */
function Ambient({ photo }: { photo: string | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!photo) return;
    const img = new Image();
    img.onload = () => {
      canvas.current?.getContext('2d')?.drawImage(img, 0, 0, 16, 16);
      setOn(true);
    };
    img.src = photo;
  }, [photo]);
  return photo ? <canvas ref={canvas} className={`px-ambient${on ? ' on' : ''}`} width={16} height={16} aria-hidden="true" /> : null;
}

function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <label className={`px-field${error ? ' bad' : ''}`}>
      {label}
      {children}
      {error ? <small className="px-err" role="alert">{error}</small> : null}
    </label>
  );
}

/** Etapa: aberta na vez dela, resumida depois de pronta e apagada enquanto não chega. */
function Step({ i, at, hint, done, onEdit, children }: { i: number; at: number; hint: string; done?: ReactNode; onEdit: (i: number) => void; children: ReactNode }) {
  const state = i === at ? 'now' : i < at ? 'done' : 'next';
  return (
    <section className={`px-step ${state}`} data-step={i} aria-current={state === 'now' ? 'step' : undefined}>
      <header>
        <span className="num" aria-hidden="true">{state === 'done' ? <svg viewBox="0 0 16 16"><path d="m3.5 8.5 3 3 6-7" /></svg> : i + 1}</span>
        <div>
          <h2>{STEPS[i]}</h2>
          {state === 'done' ? <p className="sum">{done}</p> : <p>{state === 'now' ? hint : 'Complete a etapa anterior para continuar.'}</p>}
        </div>
        {state === 'done' ? <button type="button" className="ck-link" onClick={() => onEdit(i)} aria-label={`Editar ${STEPS[i]}`}>Editar</button> : null}
      </header>
      <div className="px-fold" inert={state !== 'now'}><div><div className="px-fold-in">{children}</div></div></div>
    </section>
  );
}

/** Linha das etapas, com o caminhãozinho andando até a etapa atual. */
function Progress({ at }: { at: number }) {
  return (
    <div className="px-progress" style={{ '--at': Math.min(at, 2) / 2 } as React.CSSProperties} aria-hidden="true">
      <div className="line"><i /><span><MiniTruck /></span></div>
      <ol>{STEPS.map((s, i) => <li key={s} className={i <= at ? 'on' : ''}>{s}</li>)}</ol>
    </div>
  );
}

function PixPanel({ pix, onBack, onPaid }: { pix: PixOrder; onBack: () => void; onPaid: () => void }) {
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
const Lock = () => (
  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z" /></svg>
);
const PixMark = () => (
  <svg className="px-pixmark" viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d="M12 2.500 21.500 12 12 21.500 2.500 12zM7.200 7.300 12 12l4.800-4.700M7.200 16.700 12 12l4.800 4.700" /></svg>
);
