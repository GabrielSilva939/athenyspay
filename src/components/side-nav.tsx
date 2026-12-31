'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { onRenew, RENEW_MS, SECRET, takeStale, watchActions } from '@/lib/panel-cache';

type Router = ReturnType<typeof useRouter>;
/** Página inteira, com os dados. Sem isto o Next guarda só a moldura. */
const FULL = { kind: 'full' } as unknown as Parameters<Router['prefetch']>[1];

export type NavItem = {
  /**
   * Quando deixar a página pronta antes do clique: 'soon' logo que o painel abre, 'hover' quando o mouse chega no item.
   * Página que grava ao abrir ou busca em outro serviço fica sem isto. A que mostra segredo uma vez (SECRET) não é guardada enquanto está aberta.
   */
  ready?: 'soon' | 'hover'; href: string; label: string; icon: IconName; /** Quantos itens esperam uma ação. */ count?: number; /** Só marca na própria página, não nas de dentro. */ exact?: boolean };
export type NavGroup = { title?: string; items: NavItem[] };

export type IconName =
  | 'home'
  | 'receipt'
  | 'link'
  | 'users'
  | 'wallet'
  | 'key'
  | 'webhook'
  | 'book'
  | 'id'
  | 'palette'
  | 'shield'
  | 'bank'
  | 'list'
  | 'settings'
  | 'chart'
  | 'target'
  | 'tag'
  | 'box'
  | 'plug'
  | 'route'
  | 'chat';

const PATHS: Record<IconName, string> = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  receipt: 'M6 2h12v20l-3-2-3 2-3-2-3 2zM9 7h6M9 11h6M9 15h4',
  link: 'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  wallet: 'M20 7H5a2 2 0 0 1 0-4h13v4M3 5v14a2 2 0 0 0 2 2h15V7M16 14h.01',
  key: 'M21 2l-2 2m-7.6 7.6a5.5 5.5 0 1 1-7.8 7.8 5.5 5.5 0 0 1 7.8-7.8zM15.5 7.5l3 3L22 7l-3-3',
  webhook: 'M18 16.98h1a2 2 0 0 0 2-2v-1a2 2 0 0 0-2-2h-1M6 16.98H5a2 2 0 0 1-2-2v-1a2 2 0 0 1 2-2h1M12 2v6m0 0 4 4m-4-4-4 4M12 22v-6m0 0 4-4m-4 4-4-4',
  book: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5v15zM20 17v5H6.5a2.5 2.5 0 0 1 0-5H20',
  id: 'M3 5h18v14H3zM7 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM4 16a3 3 0 0 1 6 0M14 9h4M14 13h4',
  palette: 'M12 22a10 10 0 1 1 10-10c0 2-1.5 3-3 3h-2a2 2 0 0 0-1 3.7c.6.6.3 1.3-.1 1.6-.4.4-1 .7-3.9.7zM7 11h.01M10 7h.01M14 7h.01M17 11h.01',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  bank: 'M3 22h18M5 22V10M9 22V10M15 22V10M19 22V10M2 10l10-7 10 7H2z',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  chart: 'M3 3v18h18M7 14l4-4 3 3 5-6',
  target: 'M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4M12 2v3M12 19v3M2 12h3M19 12h3',
  box: 'M21 8 12 3 3 8v8l9 5 9-5zM3 8l9 5 9-5M12 13v8',
  plug: 'M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0zM12 18v4',
  route: 'M6 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4M18 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4M8 19h8a3.5 3.5 0 0 0 0-7H8a3.5 3.5 0 0 1 0-7h8',
  chat: 'M21 11.5a8.5 8.5 0 0 1-12.6 7.4L3 21l2.1-5.4A8.5 8.5 0 1 1 21 11.5zM8.5 11.5h.01M12.5 11.5h.01M16.5 11.5h.01',
  tag: 'M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8zM7 7h.01',
};

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="nav-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Menu lateral com destaque para a página atual. */
export function SideNav({ groups }: { groups: NavGroup[] }) {
  const pathname = usePathname();
  // Filtro e aba também são páginas guardadas.
  const search = useSearchParams().toString();
  const router = useRouter();
  // O item clicado acende na hora, antes de a página trocar.
  const [target, setTarget] = useState<string | null>(null);
  const first = useRef(true);
  const renewing = useRef(false);
  const [renewal, renew] = useTransition();
  /** Quando as páginas guardadas foram buscadas. */
  const born = useRef(0);
  const soon = groups.flatMap((g) => g.items).filter((i) => i.ready === 'soon').map((i) => i.href).join(' ');

  /** Página ainda guardada não é pedida de novo: o Next confere a validade (staleTimes em next.config.mjs). */
  const warm = useCallback(() => {
    if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
    for (const href of soon ? soon.split(' ') : []) if (!SECRET.has(href) || href !== location.pathname) router.prefetch(href, FULL);
  }, [router, soon]);

  useEffect(watchActions, []);
  useEffect(() => onRenew(() => {
    renewing.current = true;
    renew(() => router.refresh());
  }), [router]);
  useEffect(() => {
    setTarget(null);
    // Algo mudou desde que as páginas foram guardadas: esta e as próximas vêm do servidor.
    // Um clique durante a busca cancela a busca, então a página seguinte pede de novo.
    // Página guardada há mais de um minuto e meio abre na hora e se atualiza em seguida.
    const old = born.current > 0 && Date.now() - born.current > RENEW_MS;
    if (takeStale() || renewing.current || old) {
      renewing.current = true;
      renew(() => router.refresh());
    }
    const timer = setTimeout(() => {
      if (!first.current || !soon) return warm();
      // A primeira página aberta fica guardada pela metade no Next. Buscar uma vez a troca pela página inteira.
      first.current = false;
      renewing.current = true;
      renew(() => router.refresh());
    }, first.current ? 300 : 1200);
    return () => clearTimeout(timer);
  }, [pathname, search, router, warm, soon]);
  // Buscar de novo esvazia o que estava guardado: prepara outra vez.
  useEffect(() => {
    if (renewal || !renewing.current) return;
    renewing.current = false;
    born.current = Date.now();
    warm();
  }, [renewal, warm]);

  const at = target ?? pathname;
  return (
    <nav className="nav" aria-label="Menu principal" onPointerEnter={warm}>
      {groups.map((group, gi) => (
        <div key={gi} className="nav-group">
          {group.title ? <div className="group">{group.title}</div> : null}
          {group.items.map((item) => {
            const active = item.exact || item.href === '/dashboard' ? at === item.href : at.startsWith(item.href);
            return (
              <Link key={item.href} href={item.href} className={active ? 'active' : undefined} aria-current={active ? 'page' : undefined}
                onPointerEnter={item.ready ? () => router.prefetch(item.href, FULL) : undefined}
                onClick={(e) => { if (!e.defaultPrevented && !e.metaKey && !e.ctrlKey && !e.shiftKey && item.href !== pathname) setTarget(item.href); }}>
                <Icon name={item.icon} />
                <span>{item.label}</span>
                {item.count ? <b className="nav-n" aria-label={`${item.count} esperando`}>{item.count > 99 ? '99+' : item.count}</b> : null}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
