'use client';

import { useState, useTransition } from 'react';

export function NewStore({ create, first, suggestion }: { create: (name: string) => Promise<{ error: string }>; first: boolean; suggestion: string }) {
  const [open, setOpen] = useState(first);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open) return <button type="button" className="btn-primary st-new" onClick={() => setOpen(true)}>Nova loja</button>;
  return (
    <form className="st-form" action={(fd) => start(async () => setError((await create(String(fd.get('name'))))?.error ?? null))}>
      <label>
        {first ? 'Nome da sua primeira loja' : 'Nome da loja'}
        <input name="name" defaultValue={suggestion} minLength={2} maxLength={60} required autoFocus={!first} placeholder="Como o comprador conhece a loja" />
      </label>
      <button type="submit" className="btn-primary" disabled={pending}>{pending ? 'Criando…' : 'Criar loja'}</button>
      {first ? null : <button type="button" className="btn" onClick={() => setOpen(false)}>Cancelar</button>}
      {error ? <p className="ca-err" role="alert">{error}</p> : null}
    </form>
  );
}
