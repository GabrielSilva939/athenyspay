'use client';

import Link from 'next/link';
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';
import { toggleLinkAction } from '@/app/dashboard/actions';
import { Seg } from '@/components/seg';

type Moved = { moved: number; add: (n: number) => void };
const MovedContext = createContext<Moved>({ moved: 0, add: () => {} });

/** Guarda quantos links foram desativados (ou reativados) nesta visita, para os números das abas acompanharem. */
export function LinksLive({ children }: { children: ReactNode }) {
  const [moved, setMoved] = useState(0);
  const add = useCallback((n: number) => setMoved((m) => m + n), []);
  return <MovedContext.Provider value={{ moved, add }}>{children}</MovedContext.Provider>;
}

export function LinkTabs({ tabs, current }: { tabs: { id: string; label: string; count: number; href: string }[]; current: string }) {
  const { moved } = useContext(MovedContext);
  const shift: Record<string, number> = { ativos: -moved, desativados: moved };
  return (
    <Seg as="nav" className="ed-chips" aria-label="Filtrar links">
      {tabs.map((t) => (
        <Link key={t.id} href={t.href} className={t.id === current ? 'on' : ''} aria-current={t.id === current ? 'page' : undefined}>
          {t.label} <em>{t.count + (shift[t.id] ?? 0)}</em>
        </Link>
      ))}
    </Seg>
  );
}

/**
 * Chave de ativar e desativar. Muda na hora do clique e o link continua na mesma linha:
 * se ele sumisse da aba, outro com o mesmo nome tomaria o lugar e pareceria que nada aconteceu.
 */
export function LinkSwitch({ id, name, active }: { id: string; name: string; active: boolean }) {
  const { add } = useContext(MovedContext);
  const [on, setOn] = useState(active);
  const [error, setError] = useState('');
  const saving = useRef(false);

  async function toggle() {
    if (saving.current) return;
    saving.current = true;
    const next = !on;
    const step = next ? -1 : 1;
    setOn(next);
    add(step);
    setError('');
    const message = await toggleLinkAction(id, next).then((r) => r.error, () => 'Não deu para salvar. Tente de novo.');
    if (message) {
      setOn(!next);
      add(-step);
      setError(message);
    }
    saving.current = false;
  }

  return (
    <>
      <button type="button" role="switch" aria-checked={on} aria-label={`${name}: link ativo`} data-just-off={active && !on ? '' : undefined} className={`pd-switch${on ? ' on' : ''}`} title={on ? 'Desativar' : 'Ativar'} onClick={toggle}>
        <i aria-hidden="true" />{on ? 'Ativo' : 'Desativado'}
      </button>
      {error ? <small className="lk-err" role="alert">{error}</small> : null}
    </>
  );
}

/** Chave dentro de um formulário comum: já mostra o novo estado enquanto o servidor responde. */
export function FormSwitch({ active, onLabel, offLabel, onTitle, offTitle }: { active: boolean; onLabel: string; offLabel: string; onTitle: string; offTitle: string }) {
  const { pending } = useFormStatus();
  const on = pending ? !active : active;
  return (
    <button type="submit" disabled={pending} className={`pd-switch${on ? ' on' : ''}`} aria-pressed={on} title={on ? onTitle : offTitle}>
      <i aria-hidden="true" />{on ? onLabel : offLabel}
    </button>
  );
}
