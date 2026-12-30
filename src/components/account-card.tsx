'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { logoutAction } from '@/app/actions/auth';

type Props = {
  store: string;
  email: string;
  /** Pessoa física, Empresa ou tipo a definir. */
  kind: string;
  /** CPF ou CNPJ já mascarado no servidor. */
  document: string | null;
  status: string;
  active: boolean;
};

const initials = (name: string) => {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? [words[0], words[words.length - 1]].map((w) => Array.from(w)[0]) : Array.from(words[0] ?? 'A').slice(0, 2);
  return letters.join('').toUpperCase();
};

/** Card da conta no canto superior direito: e-mail e tipo de conta, com um menu curto. */
export function AccountCard({ store, email, kind, document: doc, status, active }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();

  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className={`me${open ? ' is-open' : ''}`} ref={root}>
      <button ref={button} type="button" className="me-pill" aria-expanded={open} aria-controls="me-menu" aria-label={`Sua conta: ${email}, ${kind}`} onClick={() => setOpen((v) => !v)}>
        <span className="me-avatar" aria-hidden>{initials(store)}<i className={active ? 'on' : ''} /></span>
        <span className="me-text">
          <b>{email}</b>
          <small>{kind}</small>
        </span>
        <svg className="me-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m6 9 6 6 6-6" /></svg>
      </button>
      <div className="me-menu" id="me-menu" hidden={!open}>
        <div className="me-head">
          <b>{store}</b>
          <span>{email}</span>
        </div>
        <dl>
          <div><dt>Tipo de conta</dt><dd>{kind}</dd></div>
          {doc ? <div><dt>{kind === 'Empresa' ? 'CNPJ' : 'CPF'}</dt><dd>{doc}</dd></div> : null}
          <div><dt>Situação</dt><dd>{status}</dd></div>
        </dl>
        <nav aria-label="Conta">
          <Link href="/dashboard/cadastro" onClick={() => setOpen(false)}>Minha conta</Link>
          <Link href="/dashboard/configuracoes" onClick={() => setOpen(false)}>Marca e checkout</Link>
          <Link href="/dashboard/suporte" onClick={() => setOpen(false)}>Suporte</Link>
          <form action={logoutAction}><button type="submit">Sair da conta</button></form>
        </nav>
      </div>
    </div>
  );
}
