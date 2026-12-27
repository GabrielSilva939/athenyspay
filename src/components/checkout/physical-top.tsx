'use client';

import { useEffect, useState } from 'react';
import type { BarTimer } from '@/lib/checkout-layout';
import type { CheckoutPerks, ShippingSetup } from '@/lib/physical';
import { Icon, type IconName } from './physical-icons';
import { brl, clock, useCountdown } from './shared';
import { StoreBrand } from './store-brand';

/** Topo do checkout de produto físico: barra de avisos de ponta a ponta e a marca da loja. */
export function PhysicalTop({ name, logo, accent, perks, shipping, timer }: {
  name: string;
  logo: string | null;
  accent: string;
  perks: CheckoutPerks;
  shipping: ShippingSetup;
  timer: BarTimer | null;
}) {
  const allFree = shipping.methods.every((m) => !m.cents);
  const items = [
    perks.notice ? { icon: 'tag', text: perks.notice } : null,
    perks.pixPercent ? { icon: 'pix', text: `${perks.pixPercent}% de desconto no Pix` } : null,
    allFree ? { icon: 'truck', text: 'Frete grátis neste pedido' } : shipping.freeFromCents !== null ? { icon: 'truck', text: `Frete grátis acima de ${brl(shipping.freeFromCents)}` } : null,
    perks.gift ? { icon: 'gift', text: `${perks.gift.title} de brinde acima de ${brl(perks.gift.fromCents)}` } : null,
  ].filter((x): x is { icon: IconName; text: string } => !!x);
  return (
    <div className="px-top">
      {items.length || timer ? (
        <div className="px-bar" style={{ background: timer?.bg || undefined, color: timer?.color || undefined }}>
          {timer ? <BarClock timer={timer} /> : null}
          <Notices items={items} alone={!timer} />
        </div>
      ) : null}
      <header className="px-head">
        <div>
          <StoreBrand name={name} logo={logo} accent={accent} />
          <span className="px-secure"><Icon name="shield" size={26} /><span>Pagamento<b>100% seguro</b></span></span>
        </div>
      </header>
    </div>
  );
}

function BarClock({ timer }: { timer: BarTimer }) {
  const left = useCountdown(timer.storage, timer.minutes);
  return (
    <span className="px-bar-clock" role="timer">
      <Icon name="clock" size={18} />
      <span>{left === 0 ? 'A oferta está terminando' : timer.text || 'Oferta por tempo limitado'}</span>
      <b>{clock(left ?? timer.minutes * 60)}</b>
    </span>
  );
}

/** Avisos lado a lado quando cabem. No celular, ou quando são muitos, eles se revezam no mesmo lugar. */
function Notices({ items, alone }: { items: { icon: IconName; text: string }[]; alone: boolean }) {
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (items.length < 2) return;
    const t = setInterval(() => setAt((i) => i + 1), 4200);
    return () => clearInterval(t);
  }, [items.length]);
  if (!items.length) return null;
  return (
    <span className={`px-bar-items${items.length > 2 ? (alone ? ' many' : ' turn') : ''}`}>
      {items.map((x, i) => <span key={x.icon} className={i === at % items.length ? 'on' : ''}><Icon name={x.icon} size={17} />{x.text}</span>)}
    </span>
  );
}

/** Rodapé da loja: forma de pagamento, segurança e quem está vendendo. */
export function PhysicalFooter({ store, company, email, whatsapp, seller }: {
  store: string;
  /** Só para lojas com CNPJ. O CPF de quem vende como pessoa física nunca aparece. */
  company: { name: string; cnpj: string } | null;
  email: string | null;
  whatsapp: string | null;
  seller: string | null;
}) {
  return (
    <footer className="px-foot">
      <div>
        <section>
          <strong>Forma de pagamento</strong>
          <p className="px-foot-pay"><Icon name="pix" size={18} /> Pix</p>
        </section>
        <section>
          <strong>Compra protegida</strong>
          <p><Icon name="lock" size={16} /> Conexão criptografada. Seus dados são usados apenas para esta compra.</p>
        </section>
        <section>
          <strong>{company?.name ?? seller ?? store}</strong>
          {company ? <p>CNPJ {company.cnpj}</p> : null}
          {email ? <p><a href={`mailto:${email}`}>{email}</a></p> : null}
          {whatsapp ? <p><a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noopener noreferrer">WhatsApp da loja</a></p> : null}
        </section>
      </div>
      <small>Pagamento processado por Athenys Pay</small>
    </footer>
  );
}
