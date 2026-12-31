'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';

const KEY = 'hub-sellers';

/** Guarda o filtro e a busca da lista de sellers, para o Voltar do cadastro devolver à mesma lista. */
export function RememberList() {
  useEffect(() => { try { sessionStorage.setItem(KEY, location.search); } catch { /* navegação privada */ } });
  return null;
}

export function BackToList({ href, children }: { href: string; children: ReactNode }) {
  const [query, setQuery] = useState('');
  useEffect(() => {
    try {
      const q = new URLSearchParams(sessionStorage.getItem(KEY) ?? '');
      q.delete('ok');
      q.delete('erro');
      setQuery(q.toString());
    } catch { /* navegação privada */ }
  }, []);
  return <Link className="hub-back" href={query ? `${href}?${query}` : href}><i aria-hidden>‹</i> {children}</Link>;
}

/** Linha de tabela que abre a página inteira. O link do nome continua valendo para teclado e nova aba. */
export function RowLink({ href, children }: { href: string; children: ReactNode }) {
  const router = useRouter();
  return <tr className="hub-tap" onClick={(e) => { if (!(e.target as HTMLElement).closest('a, button') && !getSelection()?.toString()) router.push(href); }}>{children}</tr>;
}
