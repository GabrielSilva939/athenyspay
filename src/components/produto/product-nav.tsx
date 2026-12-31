'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

type Item = { href: string; label: string; count?: number };
type Group = { title?: string; items: Item[] };

/** Menu lateral da página do produto: Visão geral, Configuração e Ferramentas. */
export function ProductNav({ base, offers, bumps, members, physical }: { base: string; offers: number; bumps: number; members: boolean; physical: boolean }) {
  const path = usePathname();
  const nav = useRef<HTMLElement>(null);
  // No celular o menu é uma faixa que rola para o lado: a página atual fica à vista.
  useEffect(() => {
    const el = nav.current;
    const on = el?.querySelector<HTMLElement>('.on');
    if (el && on && el.scrollWidth > el.clientWidth) el.scrollLeft = on.offsetLeft - (el.clientWidth - on.clientWidth) / 2;
  }, [path]);
  const groups: Group[] = [
    { items: [{ href: base, label: 'Visão geral' }, { href: `${base}/links`, label: 'Links', count: offers }] },
    {
      title: 'Configuração',
      items: [
        { href: `${base}/produto`, label: 'Produto' },
        ...(physical ? [{ href: `${base}/variacoes`, label: 'Variações' }] : []),
        { href: `${base}/pagamento`, label: 'Pagamento' },
        { href: `${base}/entrega`, label: 'Entrega' },
        { href: `${base}/loja`, label: 'Loja própria' },
        ...(members ? [{ href: `${base}/membros`, label: 'Área de membros' }] : []),
      ],
    },
    {
      title: 'Ferramentas',
      items: [
        { href: `${base}/checkout`, label: 'Personalizar checkout', count: offers },
        { href: `${base}/ofertas`, label: 'Ofertas', count: offers },
        { href: `${base}/order-bump`, label: 'Order bump', count: bumps },
        { href: `${base}/upsell`, label: 'Upsell e página de obrigado' },
        { href: `${base}/exit-popup`, label: 'Promoção exit popup' },
        { href: `${base}/cupons`, label: 'Cupons' },
      ],
    },
  ];
  return (
    <nav className="pd-nav" ref={nav} aria-label="Menu do produto">
      {groups.map((g, i) => (
        <div key={i} className="pd-nav-group">
          {g.title ? <div className="pd-nav-title">{g.title}</div> : null}
          {g.items.map((it) => {
            const active = it.href === base ? path === base : path.startsWith(it.href);
            return (
              <Link key={it.href} href={it.href} className={active ? 'on' : undefined} aria-current={active ? 'page' : undefined}>
                <span>{it.label}</span>
                {it.count ? <em>{it.count}</em> : null}
                <i aria-hidden="true">›</i>
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
