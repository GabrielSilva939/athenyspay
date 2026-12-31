'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';

/**
 * Casca do painel. No desktop, a sidebar fica fixa à esquerda.
 * No celular, a sidebar vira um menu deslizante aberto pelo botão no canto superior esquerdo.
 */
export function AppShell({ sidebar, children }: { sidebar: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  // Fecha o menu ao navegar para outra página.
  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <div className={`app${open ? ' nav-open' : ''}`}>
      <header className="mobilebar">
        <button
          type="button"
          className="burger"
          aria-label={open ? 'Fechar menu' : 'Abrir menu'}
          aria-expanded={open}
          aria-controls="app-sidebar"
          onClick={() => setOpen((v) => !v)}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            {open ? (
              <>
                <line x1="6" y1="6" x2="18" y2="18" />
                <line x1="18" y1="6" x2="6" y2="18" />
              </>
            ) : (
              <>
                <line x1="4" y1="7" x2="20" y2="7" />
                <line x1="4" y1="12" x2="20" y2="12" />
                <line x1="4" y1="17" x2="20" y2="17" />
              </>
            )}
          </svg>
        </button>
        <span className="mobilebar-brand">
          <i className="mark" /> ATHENYS <span>PAY</span>
        </span>
      </header>
      <div className="scrim" aria-hidden="true" onClick={() => setOpen(false)} />
      <div id="app-sidebar" className="sidebar-slot" onClick={(e) => { if ((e.target as Element).closest('a')) setOpen(false); }}>
        {sidebar}
      </div>
      <div className="main">{children}</div>
    </div>
  );
}
