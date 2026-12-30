'use client';

import { useEffect, useRef, useState } from 'react';
import {
  NO_PERKS, PHYSICAL_LIMITS, arrivalLabel, deadlineLabel, isOfferSoldOut, maxQuantity, pixDiscount, quoteShipping, suggestEmail, variantLabel, type PhysicalOffer, type PixOrder,
} from '@/lib/physical';
import { isValidDocument } from '@/lib/document';
import { ASK_ALL, hideDocument, hidePhone, type Buyer } from '@/lib/handoff';
import { UF_LIST } from '@/lib/uf';
import { lookupCep, maskZip } from '@/lib/viacep';
import type { CheckoutProps } from './checkout-form';
import { ArrivalFilm, type ArrivalHandle } from './arrival-film';
import { DeliveryFilm, type FilmHandle } from './delivery-film';
import { Gallery } from './gallery';
import { Icon, Parcel } from './physical-icons';
import { Field, Goals, News, PixPanel, ShippingLabel, Step, Ticker, calm, type Goal } from './physical-parts';
import { ExitPopup, brl, maskDocument, maskPhone, useCoupon } from './shared';
import { StoreBrand } from './store-brand';
import { trackPurchase } from './track-purchase';
import { TrackingFields } from './tracking-fields';
import { TRUCK_LEAVE_MS, TRUCK_LOAD_MS, TruckScene } from './truck-scene';

const EMPTY = { name: '', company: '', email: '', emailConfirm: '', phone: '', document: '', zip: '', street: '', number: '', complement: '', district: '', city: '', state: '' };
type Fields = typeof EMPTY;
type Errors = Partial<Record<keyof Fields | 'shipping', string>>;
type Phase = 'form' | 'loading' | 'leaving' | 'pix';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const digits = (v: string) => v.replace(/\D/g, '');
/** Os dados vindos da loja, no formato dos campos. O e-mail já foi conferido lá: não se pede de novo. */
const fromStore = (b: Buyer): Fields => ({ ...b, emailConfirm: b.email, phone: maskPhone(b.phone), document: maskDocument(b.document), zip: maskZip(b.zip) });
const isEmail = (v: string) => /^\S+@\S+\.\S{2,}$/.test(v.trim());

/**
 * Checkout de produto físico. De um lado, a vitrine com o pedido que veio da loja. Do outro, uma pergunta por vez
 * e a etiqueta de envio, que se preenche com as respostas. O Pix é pago na mesma página.
 */
export function PhysicalCheckout(props: CheckoutProps & { physical: PhysicalOffer }) {
  const { physical: offer, perks = NO_PERKS, ask = ASK_ALL } = props;
  // Fica com o que veio da loja na abertura, mesmo que a página seja atualizada no meio da compra.
  const [given] = useState(() => (props.given ? { at: props.given.at, f: fromStore(props.given.buyer) } : null));
  const [f, setF] = useState<Fields>(given?.f ?? EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [business, setBusiness] = useState(given ? digits(given.f.document).length === 14 : false);
  const [step, setStep] = useState(() => (given ? firstMissing(given.f) : 0));
  // Com dados da loja, a primeira etapa mostra só estes campos, até o comprador pedir para alterar.
  const [asked, setAsked] = useState<string[] | null>(() => (given ? Object.keys(check(0, given.f)) : null));
  const [cep, setCep] = useState<'idle' | 'searching' | 'found' | 'manual'>(() => (!given || digits(given.f.zip).length !== 8 ? 'idle' : given.f.street && given.f.district && given.f.city && given.f.state ? 'found' : 'searching'));
  const [cepNote, setCepNote] = useState('');
  // A escolha vem da loja, no endereço. Na prévia do painel, mostra a primeira variação disponível.
  const [choice, setChoice] = useState<(string | null)[]>(() => props.choice?.values ?? offer.variants.find((v) => v.stock !== 0)?.label.split(' / ') ?? offer.options.map(() => null));
  // Link aberto sem a escolha da loja: só aí o comprador escolhe aqui.
  const [mustPick] = useState(() => choice.includes(null));
  const [pickError, setPickError] = useState('');
  const [quantity, setQuantity] = useState(props.choice?.quantity ?? 1);
  // No celular o resumo começa fechado, com a foto pequena e o total à vista.
  const [open, setOpen] = useState(mustPick);
  const [dock, setDock] = useState(false);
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
  const zipAsked = useRef(cep === 'found' ? digits(f.zip) : '');
  const store = `ath_pix_${props.linkId}`;
  const draft = `ath_form_${props.linkId}`;

  const variant = choice.every((c): c is string => c !== null) && choice.length ? variantLabel(choice as string[]) : null;
  const picked = variant !== null || !offer.options.length;
  const max = maxQuantity(offer, variant);
  const soldOut = isOfferSoldOut(offer) || (picked && max === 0);
  const units = Math.max(1, Math.min(quantity, max || 1));
  const bumps = props.bumps.filter((b) => selected.includes(b.id));
  const coupon = useCoupon(props.previewCoupon, selected, units);
  const products = props.priceCents * units;
  const subtotal = products + bumps.reduce((s, b) => s + b.amountCents, 0);
  const storeOff = props.order?.discountCents ?? 0;
  const discount = coupon.applied ? Math.min(coupon.applied.discountCents, subtotal - 100) : 0;
  const methods = quoteShipping(offer.shipping, subtotal);
  const method = methods.find((m) => m.id === methodId) ?? methods[0];
  const pixOff = pixDiscount(perks.pixPercent, subtotal - discount);
  const total = subtotal - storeOff - discount - pixOff + method.cents;
  const gift = perks.gift && subtotal >= perks.gift.fromCents ? perks.gift : null;
  const free = offer.shipping.freeFromCents;
  const saved = storeOff + discount + pixOff + (offer.shipping.methods.find((m) => m.id === method.id)?.cents ?? 0) - method.cents;
  const goals: Goal[] = [
    ...(free !== null && offer.shipping.methods.some((m) => m.cents) ? [{ icon: 'truck' as const, from: free, name: offer.shipping.methods.length > 1 ? `frete grátis (${offer.shipping.methods.reduce((a, b) => (b.cents < a.cents ? b : a)).name})` : 'frete grátis' }] : []),
    ...(perks.gift ? [{ icon: 'gift' as const, from: perks.gift.fromCents, name: perks.gift.title }] : []),
  ];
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

  // Recarregar a página não apaga o que já foi digitado nem o pedido. O CPF não é guardado, e tudo some ao fechar a aba.
  useEffect(() => {
    if (!transparent) return;
    try {
      const old = JSON.parse(sessionStorage.getItem(draft) ?? 'null') as { at?: number; f: Fields; quantity: number; methodId: string; selected: string[]; coupon: string } | null;
      // O comprador voltou da loja com dados novos: o rascunho antigo não vale mais.
      if (!old || (given && old.at !== given.at)) {
        void completeAddress(f);
        return;
      }
      const data = { ...EMPTY, ...old.f, ...(given ? { document: given.f.document, company: given.f.company } : null) };
      setF(data);
      setMethodId(old.methodId);
      const extras = old.selected.filter((id) => props.bumps.some((b) => b.id === id));
      setSelected(extras);
      // A quantidade que vem da loja vale mais do que a da visita anterior.
      if (!props.choice?.quantity) setQuantity(old.quantity);
      if (old.coupon) coupon.use(old.coupon, extras, props.choice?.quantity ?? old.quantity);
      if (old.f.street) {
        zipAsked.current = digits(old.f.zip);
        setCep('manual');
        if (given) setStep(firstMissing(data));
      } else void completeAddress(data);
    } catch {
      /* sem armazenamento */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!transparent || (f === (given?.f ?? EMPTY) && !selected.length && quantity === (props.choice?.quantity ?? 1))) return;
    try {
      sessionStorage.setItem(draft, JSON.stringify({ at: given?.at, f: { ...f, document: '', company: '' }, quantity, methodId, selected, coupon: coupon.applied?.code ?? '' }));
    } catch {
      /* sem armazenamento */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f, quantity, methodId, selected, coupon.applied]);

  // A barra do celular aparece só enquanto o botão da etapa está fora da tela.
  useEffect(() => {
    const button = form.current?.querySelector(`[data-step="${step}"] .ck-submit`);
    if (!button || !transparent) return;
    const io = new IntersectionObserver(([e]) => setDock(!e.isIntersecting));
    io.observe(button);
    return () => io.disconnect();
  }, [step, phase, transparent]);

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
    try {
      sessionStorage.removeItem(draft);
    } catch {
      /* sem armazenamento */
    }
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

  function check(which: number, f: Fields, business = digits(f.document).length === 14): Errors {
    const e: Errors = {};
    if (which === 0) {
      if (ask.customer) {
        if (f.name.trim().length < 3) e.name = 'Digite o seu nome completo.';
        if (!isEmail(f.email)) e.email = 'Confira o e-mail.';
        if (props.confirmEmail && f.emailConfirm.trim().toLowerCase() !== f.email.trim().toLowerCase()) e.emailConfirm = 'Os e-mails não são iguais.';
        if (digits(f.phone).length < 10) e.phone = 'Digite o celular com DDD.';
      }
      const doc = digits(f.document).length;
      if (!ask.document) return e;
      if (business) {
        if (ask.customer && f.company.trim().length < 2) e.company = 'Digite o nome da empresa.';
        if (doc !== 14) e.document = 'Digite os 14 números do CNPJ.';
      } else if ((props.requireDocument || doc) && doc !== 11) e.document = 'Digite os 11 números do CPF.';
      if (!e.document && props.requireDocument && !isValidDocument(f.document)) e.document = `Confira o ${business ? 'CNPJ' : 'CPF'}: tem número errado.`;
    }
    if (which === 1 && ask.address) {
      if (digits(f.zip).length !== 8) e.zip = 'Digite os 8 números do CEP.';
      if (!f.street.trim()) e.street = 'Digite a rua.';
      if (!f.number.trim()) e.number = 'Digite o número.';
      if (!f.district.trim()) e.district = 'Digite o bairro.';
      if (!f.city.trim()) e.city = 'Digite a cidade.';
      if (!UF_LIST.includes(f.state)) e.state = 'Escolha a UF.';
    }
    return e;
  }

  function firstMissing(data: Fields): number {
    return [0, 1].find((i) => Object.keys(check(i, data)).length) ?? 2;
  }

  /** A loja mandou o CEP sem o endereço inteiro: busca o que falta e, se fechar tudo, segue para o pagamento. */
  async function completeAddress(data: Fields) {
    const zip = digits(data.zip);
    if (!given || !ask.address) return;
    if (zip.length !== 8) return setCep('idle');
    if (data.street && data.district && data.city && data.state) return;
    zipAsked.current = zip;
    const found = await lookupCep(zip).catch(() => null);
    if (zipAsked.current !== zip) return;
    const patch = Object.fromEntries(Object.entries(found ?? {}).filter(([k]) => !data[k as keyof Fields]));
    const full = { ...data, ...patch };
    setF((old) => ({ ...old, ...patch }));
    setCep(full.street && full.district && full.city && full.state ? 'found' : 'manual');
    if (!Object.keys(check(0, full)).length) setStep(firstMissing(full));
  }

  function goTo(i: number) {
    if (i < 1) setAsked(null);
    setStep(i);
    requestAnimationFrame(() => {
      const root = form.current?.closest('.px-main');
      form.current?.querySelector<HTMLElement>(`[data-step="${i}"] h2`)?.focus({ preventScroll: true });
      // Só rola se a etiqueta já saiu da tela por cima.
      const label = root?.querySelector('.px-label');
      if (label && label.getBoundingClientRect().top < 0) label.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });
    });
  }

  function needPick(): boolean {
    if (picked) return false;
    const i = choice.indexOf(null);
    setPickError(`Escolha: ${offer.options[i].name}`);
    setOpen(true);
    order.current?.querySelector('.px-options')?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'center' });
    return true;
  }

  function next() {
    if (needPick()) return;
    const e = check(step, f, business);
    setErrors(e);
    const first = Object.keys(e)[0];
    if (first) {
      requestAnimationFrame(() => form.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus());
      return;
    }
    // Quem já tem o endereço completo não passa por ele de novo.
    goTo(step === 0 && !Object.keys(check(1, f)).length ? 2 : step + 1);
  }

  async function submit(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (phase !== 'form') return;
    if (step < 2) return next();
    if (needPick()) return;
    for (const i of [0, 1]) {
      const e = check(i, f, business);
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
    // A foto voa de onde ela está à vista: a grande no computador, a miniatura no celular.
    const pic = thumb ? ([...(order.current?.querySelectorAll('.px-poster, .px-thumb') ?? [])].map((el) => el.getBoundingClientRect()).find((b) => b.width > 0 && b.height > 0) ?? null) : null;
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
    goTo([0, 1].find((i) => Object.keys(check(i, f, business)).length) ?? 2);
  }

  /** O valor está esgotado em todas as combinações possíveis com o que já foi escolhido. */
  function gone(option: number, label: string) {
    const fits = offer.variants.filter((v) => {
      const parts = v.label.split(' / ');
      return parts[option] === label && choice.every((c, i) => i === option || c === null || parts[i] === c);
    });
    return fits.length > 0 && fits.every((v) => v.stock === 0);
  }

  const fixMail = suggestEmail(f.email);
  const lines = (
    <dl className="px-lines">
      <div><dt>Produtos</dt><dd>{brl(subtotal)}</dd></div>
      <div><dt>Frete<small>{[method.name, deadlineLabel(method)].filter(Boolean).join(' · ')}</small></dt><dd className={method.cents ? '' : 'free'}>{method.cents ? brl(method.cents) : 'Grátis'}</dd></div>
      {storeOff ? <div className="off"><dt>Desconto</dt><dd>-{brl(storeOff)}</dd></div> : null}
      {discount ? <div className="off"><dt>Cupom {coupon.applied?.code}</dt><dd>-{brl(discount)}</dd></div> : null}
      {pixOff ? <div className="off"><dt>Desconto no Pix ({perks.pixPercent}%)</dt><dd>-{brl(pixOff)}</dd></div> : null}
      <div className="px-total"><dt>Total</dt><dd><Ticker cents={total} /></dd></div>
      {saved > 0 ? <div className="px-saved"><dt>Você economiza {brl(saved)}</dt></div> : null}
    </dl>
  );
  const couponBox = props.couponField === false || locked ? null : (
    <div className="px-coupon">
      <div>
        <Icon name="tag" size={18} />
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
        <button type="button" onClick={coupon.apply} disabled={!coupon.code.trim() || coupon.checking}>{coupon.checking ? 'Conferindo…' : 'Aplicar'}</button>
      </div>
      {coupon.message ? <p className={`small ${coupon.applied ? 'ck-ok' : 'ck-err'}`} aria-live="polite">{coupon.message}</p> : null}
    </div>
  );
  const go = soldOut ? 'Produto esgotado' : step === 0 ? 'Continuar' : step === 1 ? 'Enviar para este endereço' : `Gerar Pix de ${brl(total)}`;
  const arrives = step > 0 ? arrivalLabel(method) : null;
  // Com o endereço pronto, a escolha do frete vai para junto do pagamento.
  const shipHere = !!given && methods.length > 1;
  const edit = (i: number) => ((i === 0 ? ask.customer || ask.document : ask.address) && (step > i || (i === 0 && asked && ask.customer)) && !locked ? () => goTo(i) : undefined);
  const editable = !!(ask.customer || ask.document || ask.address);
  const phoneSeen = hidePhone(f.phone) || props.seen?.phone;
  const docSeen = hideDocument(f.document) || props.seen?.document || '';
  const label = [
    { key: 'who', name: 'Para', main: f.name.trim(), rest: [business ? f.company.trim() : '', ...(step > 0 || given ? [[f.email, phoneSeen?.replace(' ', '\u00a0')].filter(Boolean).join(', '), docSeen && `${docSeen.length > 14 ? 'CNPJ' : 'CPF'} ${docSeen}`] : [])], now: step === 0, onEdit: edit(0) },
    {
      key: 'where',
      name: 'Entrega',
      main: [f.street.trim(), f.number.trim()].filter(Boolean).join(', ') + (f.complement.trim() ? ` (${f.complement.trim()})` : ''),
      rest: [[f.district.trim(), [f.city.trim(), f.state].filter(Boolean).join('/')].filter(Boolean).join(', ')],
      now: step === 1,
      onEdit: edit(1),
    },
    { key: 'how', name: 'Envio', main: step > 0 ? method.name : '', rest: [arrives ? `Previsão pagando hoje: ${arrives}` : ''] },
  ];
  const shipping = (
    <fieldset className="px-methods">
      <legend>Como você quer receber</legend>
      {methods.map((m) => {
        const arrival = arrivalLabel(m);
        return (
          <label key={m.id} className={m.id === method.id ? 'on' : ''}>
            <input type="radio" name="shippingMethod" value={m.id} checked={m.id === method.id} onChange={() => setMethodId(m.id)} />
            <span><strong>{m.name}</strong>{arrival ? <small>Previsão: {arrival}</small> : null}</span>
            <b className={m.cents ? '' : 'free'}>{m.cents ? brl(m.cents) : 'Grátis'}</b>
          </label>
        );
      })}
    </fieldset>
  );
  const doc = business ? 'CNPJ' : `CPF${props.requireDocument ? '' : ' (opcional)'}`;
  // Campo que a loja já pediu nunca aparece.
  const shows = (k: keyof Fields) => (k === 'document' ? ask.document : ask.customer && (k !== 'company' || ask.document)) && (!asked || asked.includes(k));
  const first = f.name.trim().split(/\s+/)[0];

  return (
    <div className="px">
      <div className="px-in">
        <div className={`px-split${phase === 'form' ? ' filling' : ''}`}>
          <aside className="px-side" aria-labelledby="px-order">
            <div className="px-shop"><StoreBrand name={props.brandName ?? ''} logo={props.brandLogo ?? null} accent="var(--ck-accent)" /></div>
            <section className={`px-order${open ? ' open' : ''}`} ref={order}>
              <button type="button" className="px-peek" aria-expanded={open} aria-controls="px-order-body" onClick={() => setOpen(!open)}>
                <span className="px-thumb">{thumb ? <img src={thumb} alt="" /> : <Parcel />}<em>{props.order ? props.order.items.reduce((s, i) => s + i.quantity, 0) : units}</em></span>
                <span><small>Resumo do seu pedido</small><strong>{props.title}</strong><small>{open ? 'Fechar' : gallery.length > 1 ? `Ver ${gallery.length} fotos e detalhes` : 'Ver detalhes'}<Icon name="down" size={15} stroke={2.2} /></small></span>
                <b><Ticker cents={pix?.amountCents ?? total} /></b>
              </button>
              <div className="px-order-body" id="px-order-body">
                {gallery.length ? <Gallery photos={gallery} title={props.title} chosen={choice.filter(Boolean).join(' · ')} /> : <div className="px-crate"><Parcel /></div>}
                <h2 id="px-order">Resumo do seu pedido</h2>
                <div className="px-item lead">
                  <div>
                    <h1>{props.title}</h1>
                    {props.order?.items.length === 1 && props.order.items[0].details ? <p>{props.order.items[0].details}</p> : null}
                    {choice.some(Boolean) ? <p>{choice.map((c, i) => (c ? `${offer.options[i].name}: ${c}` : '')).filter(Boolean).join(' · ')}</p> : null}
                  </div>
                  {props.order ? (props.order.items.length === 1 ? <p>{props.order.items[0].quantity} {props.order.items[0].quantity === 1 ? 'unidade' : 'unidades'}</p> : null) : soldOut || locked ? <p>{units} {units === 1 ? 'unidade' : 'unidades'}</p> : (
                    <div className="px-qty" role="group" aria-label="Quantidade">
                      <button type="button" aria-label="Diminuir" disabled={units <= 1} onClick={() => setQuantity(units - 1)}>−</button>
                      <span aria-live="polite">{units}</span>
                      <button type="button" aria-label="Aumentar" disabled={units >= Math.min(max || 1, PHYSICAL_LIMITS.quantity)} onClick={() => setQuantity(units + 1)}>+</button>
                    </div>
                  )}
                </div>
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
                {props.order && props.order.items.length > 1 ? props.order.items.map((i, n) => (
                  <div className="px-item" key={n}>
                    <span className="px-item-pic">{i.image ? <img src={i.image} alt="" /> : <Icon name="tag" size={20} />}</span>
                    <strong>{i.name}<small>{[i.details, i.quantity > 1 ? `${i.quantity} unidades` : ''].filter(Boolean).join(' · ')}</small></strong>
                    <b>{brl(i.cents * i.quantity)}</b>
                  </div>
                )) : null}
                {bumps.map((b) => (
                  <div className="px-item in" key={b.id}>
                    <span className="px-item-pic">{b.photo ? <img src={b.photo} alt="" /> : '+'}</span>
                    <strong>{b.title}</strong>
                    <b>{brl(b.amountCents)}</b>
                  </div>
                ))}
                {gift ? (
                  <div className="px-item in gift">
                    <span className="px-item-pic">{gift.photo ? <img src={gift.photo} alt="" /> : <Icon name="gift" size={24} />}</span>
                    <strong>{gift.title}<small>Seu brinde</small></strong>
                    <b className="free">Grátis</b>
                  </div>
                ) : null}
                <Goals goals={goals} subtotal={subtotal} />
                {couponBox}
                {lines}
                {props.salesCount ? <p className="px-sales"><span className="ck-dot" aria-hidden="true" /> {props.salesCount} {props.salesCount === 1 ? 'pessoa comprou' : 'pessoas compraram'} nas últimas 24 horas</p> : null}
                {props.message ? <p className="ck-note">{props.message}</p> : null}
              </div>
            </section>
          </aside>
          <div className="px-main">
            <News perks={perks} shipping={offer.shipping} timer={props.timer ?? null} />
            {props.top ? <div className="px-slot before">{props.top}</div> : null}
            <ShippingLabel lines={label} code={digits(f.zip)} stamp={phase === 'pix' ? 'Aguardando Pix' : null} />
            <form className="px-form" ref={form} onSubmit={submit} noValidate>
              <TrackingFields linkId={props.linkId} />
              <input type="hidden" name="quantity" value={units} />
              {choice.map((c, i) => <input key={i} type="hidden" name="option" value={c ?? ''} />)}

              {(phase === 'loading' || phase === 'leaving') && !filming ? <TruckScene phase={phase} brand={props.brandName ?? ''} photo={thumb} /> : null}
              {phase === 'pix' && pix ? <PixPanel pix={pix} onBack={backToForm} onPaid={paid} fixed={!editable && methods.length < 2 && !props.bumps.length} /> : null}

              <div hidden={phase !== 'form' && !(filming && phase === 'loading')} className="px-steps">
                <Step i={0} at={step} title={asked ? `Falta pouco${first ? `, ${first}` : ''}` : 'Para quem é a encomenda?'} hint={asked ? 'Seus dados vieram da loja. Complete só o que falta.' : 'Comece pelo nome. A etiqueta se preenche com você.'}>
                  {business && shows('company') ? <Field label="Nome da empresa" error={errors.company} ok={f.company.trim().length > 1}><input name="company" autoComplete="organization" maxLength={120} value={f.company} onChange={(e) => set({ company: e.target.value })} /></Field> : null}
                  {shows('name') ? <Field label={business ? 'Nome de quem recebe' : 'Nome completo'} error={errors.name} ok={f.name.trim().length > 2}><input name="name" autoComplete="name" maxLength={120} placeholder="Como está no documento" value={f.name} onChange={(e) => set({ name: e.target.value })} /></Field> : null}
                  {shows('email') ? <Field label="E-mail" error={errors.email} ok={isEmail(f.email) && !fixMail}><input name="email" type="email" autoComplete="email" maxLength={160} placeholder="voce@email.com" value={f.email} onChange={(e) => set({ email: e.target.value })} /></Field> : null}
                  {fixMail && shows('email') ? <button type="button" className="px-fix" onClick={() => set({ email: fixMail })}>Você quis dizer <b>{fixMail}</b>?</button> : null}
                  {props.confirmEmail && shows('emailConfirm') ? <Field label="Confirme o e-mail" error={errors.emailConfirm}><input name="emailConfirm" type="email" autoComplete="off" value={f.emailConfirm} onPaste={(e) => e.preventDefault()} onChange={(e) => set({ emailConfirm: e.target.value })} /></Field> : null}
                  {shows('phone') ? <Field label="Celular / WhatsApp" error={errors.phone} ok={digits(f.phone).length === 11}><input name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="(11) 90000-0000" value={f.phone} onChange={(e) => set({ phone: maskPhone(e.target.value) })} /></Field> : null}
                  {shows('document') ? (
                    <Field label={doc} error={errors.document} ok={digits(f.document).length === (business ? 14 : 11)}>
                      <input name="document" inputMode="numeric" autoComplete="off" placeholder={business ? '00.000.000/0000-00' : '000.000.000-00'} maxLength={business ? 18 : 14} value={f.document} onChange={(e) => set({ document: maskDocument(e.target.value) })} />
                    </Field>
                  ) : null}
                  {asked || !ask.customer || !ask.document ? null : <button type="button" role="switch" aria-checked={business} className="px-firm" onClick={() => { setBusiness(!business); set({ document: '', company: '' }); }}><i />Comprar como empresa</button>}
                  {(['company', 'name', 'email', 'emailConfirm', 'phone', 'document'] as const).map((k) => (shows(k) ? null : <input key={k} type="hidden" name={k} value={f[k]} />))}
                  <button type="submit" className="ck-submit" disabled={soldOut}>{go}<Icon name="arrow" /></button>
                </Step>

                <Step i={1} at={step} title={first ? `Onde a gente entrega, ${first}?` : 'Onde a gente entrega?'} hint={given?.f.zip ? 'Complete só o que falta do endereço.' : 'Digite o CEP e o endereço aparece sozinho.'}>
                  <Field label="CEP" error={errors.zip} ok={cep === 'found' || cep === 'manual'}>
                    <input name="zip" inputMode="numeric" autoComplete="postal-code" placeholder="00000-000" maxLength={9} value={f.zip} onChange={(e) => void changeZip(e.target.value)} />
                  </Field>
                  {cep === 'searching' ? <p className="px-note" role="status"><i className="px-spin" aria-hidden="true" /> Buscando o endereço…</p> : null}
                  {cepNote ? <p className="px-note" role="status">{cepNote}</p> : null}
                  {cep === 'found' ? (
                    <div className="px-address">
                      <Icon name="pin" size={22} />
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
                        <Field label="Complemento"><input name="complement" maxLength={60} placeholder="Apto, bloco" value={f.complement} onChange={(e) => set({ complement: e.target.value })} /></Field>
                      </div>
                      {shipHere ? null : shipping}
                    </>
                  ) : null}
                  <button type="submit" className="ck-submit" disabled={cep === 'searching'}>Enviar para este endereço<Icon name="arrow" /></button>
                </Step>

                <Step i={2} at={step} title={given && first ? `Tudo pronto, ${first}. Falta o Pix.` : 'Tudo pronto. Falta o Pix.'} hint={given ? `Seus dados vieram da loja. ${editable ? 'Algo mudou? Toque em Alterar.' : 'É só pagar.'}` : 'Confira a etiqueta acima. Se algo mudou, toque em Alterar.'}>
                  <div className="px-pay">
                    <Icon name="pix" size={30} />
                    <span><strong>Pix</strong><small>Cai em segundos. O código vale por {props.pixMinutes} minutos.</small></span>
                    {pixOff ? <b>{perks.pixPercent}% de desconto</b> : null}
                  </div>
                  {given && fixMail && ask.customer ? <button type="button" className="px-fix" onClick={() => set({ email: fixMail, emailConfirm: fixMail })}>Você quis dizer <b>{fixMail}</b>?</button> : null}
                  {shipHere ? shipping : null}
                  {props.bumps.map((b) => (
                    <label key={b.id} className={`ck-bump b-${props.bumpStyle ?? 'destaque'}${b.photo ? ' pic' : ''}${selected.includes(b.id) ? ' on' : ''}`}>
                      <input type="checkbox" name="bump" value={b.id} checked={selected.includes(b.id)} onChange={() => setSelected((s) => (s.includes(b.id) ? s.filter((x) => x !== b.id) : [...s, b.id]))} />
                      <span className="ck-bump-tag">Oferta especial</span>
                      {b.photo ? <img className="ck-bump-photo" src={b.photo} alt="" loading="lazy" /> : null}
                      <span className="ck-bump-body"><strong>Sim, eu quero {b.title}</strong>{b.description ? <span className="small muted">{b.description}</span> : null}</span>
                      <span className="ck-bump-price">+{brl(b.amountCents)}</span>
                    </label>
                  ))}
                  <div className="px-mobile">{couponBox}{lines}</div>
                  {error ? <div className="alert-error" role="alert">{error}</div> : null}
                  <button type="submit" className="ck-submit px-go" disabled={soldOut || coupon.checking}>{go}</button>
                  <p className="px-safe"><Icon name="lock" size={15} /> Seus dados são usados só nesta compra.</p>
                </Step>
              </div>
            </form>
            {props.guaranteeDays || props.testimonials.length ? (
              <div className="px-more">
                {props.guaranteeDays ? (
                  <div className="px-promise"><Icon name="shield" size={26} /><div><strong>Garantia de {props.guaranteeDays} dias</strong><p>Se não ficar satisfeito, peça o reembolso dentro do prazo.</p></div></div>
                ) : null}
                {props.testimonials.map((t, i) => (
                  <figure key={i} className="ck-quote">
                    <blockquote>{t.text}</blockquote>
                    <figcaption><span className="ck-stars" aria-label="5 estrelas">★★★★★</span>{t.name}</figcaption>
                  </figure>
                ))}
              </div>
            ) : null}
            {props.bottom ? <div className="px-slot after">{props.bottom}</div> : null}
            {props.footer}
          </div>
        </div>
      </div>
      {transparent && !locked ? (
        <div className={`px-dock${dock ? ' on' : ''}`} inert={!dock}>
          <span><small>Total</small><b>{brl(total)}</b></span>
          <button type="button" className="ck-submit" disabled={soldOut || coupon.checking} onClick={() => form.current?.requestSubmit()}>{soldOut ? go : step === 2 ? 'Gerar Pix' : 'Continuar'}</button>
        </div>
      ) : null}
      {transparent ? <DeliveryFilm handle={film} photo={thumb} place={place} theme={() => themeOf(form.current)} /> : null}
      {transparent ? <ArrivalFilm handle={arrival} order={pix} storeUrl={props.storeUrl ?? null} theme={() => themeOf(form.current)} /> : null}
      {props.exitPopup && !locked ? <ExitPopup linkId={props.linkId} promo={props.exitPopup} onAccept={(code) => coupon.use(code)} /> : null}
    </div>
  );
}

/** Cores do checkout para a tela do filme, que fica fora da árvore da página. */
function themeOf(el: Element | null): React.CSSProperties {
  if (!el) return {};
  const css = getComputedStyle(el);
  return Object.fromEntries(['--bg', '--text', '--ck-accent', '--ck-on'].map((k) => [k, css.getPropertyValue(k)]));
}
