'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { createLinkAction, deleteLinkAction } from '@/app/dashboard/actions';
import { SubmitButton } from './client-ui';
import { PhotoInput } from './photo-input';

/** Botão "Novo link" e a janela com o formulário. */
export function NewLinkButton({ canCreate }: { canCreate: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [state, action] = useActionState(createLinkAction, null);
  // Campos controlados: o React limpa o formulário depois da ação, e um erro não pode apagar o que foi digitado.
  const [f, setF] = useState({ name: '', amount: '', description: '' });
  return (
    <>
      <button type="button" className="btn-primary" onClick={() => ref.current?.showModal()} disabled={!canCreate} title={canCreate ? undefined : 'Disponível após a aprovação do cadastro'}>+ Novo link</button>
      <dialog ref={ref} className="lk-dialog" aria-labelledby="lk-novo" onClick={(e) => e.target === ref.current && ref.current?.close()}>
        <form action={action}>
          <header className="spread">
            <h2 id="lk-novo">Novo link de pagamento</h2>
            <button type="button" className="lk-x" onClick={() => ref.current?.close()} aria-label="Fechar">✕</button>
          </header>
          <label>Nome do produto<input name="name" required minLength={2} maxLength={100} placeholder="Curso online" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label>Preço (R$)<input name="amount" required inputMode="decimal" placeholder="297,00" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></label>
          <label>Descrição (opcional)<textarea name="description" rows={2} maxLength={300} placeholder="Acesso vitalício ao conteúdo" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
          <PhotoInput />
          {state?.error ? <p className="ed-status err" role="alert">{state.error}</p> : null}
          <SubmitButton className="btn-primary btn-block">Criar link</SubmitButton>
        </form>
      </dialog>
    </>
  );
}

/** Menu "⋯" de cada link: abrir, montar a página e excluir (só quando nunca gerou cobrança). */
export function LinkMenu({ id, name, active, canDelete, aba, q }: { id: string; name: string; active: boolean; canDelete: boolean; aba: string; q: string }) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return setConfirming(false);
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div className="lk-menu" ref={ref}>
      <button type="button" className="btn-sm" aria-expanded={open} aria-label={`Mais opções de ${name}`} onClick={() => setOpen((o) => !o)}>⋯</button>
      {open ? (
        <div className="lk-pop">
          {active ? <a href={`/l/${id}`} target="_blank" rel="noreferrer">Abrir checkout</a> : null}
          <a href={`/dashboard/checkout/${id}/construtor`}>Montar página</a>
          {!canDelete ? null : confirming ? (
            <form action={deleteLinkAction}>
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="aba" value={aba} />
              <input type="hidden" name="q" value={q} />
              <p>Excluir de vez?</p>
              <SubmitButton className="btn-sm btn-danger" pendingLabel="Excluindo…">Sim, excluir</SubmitButton>
            </form>
          ) : (
            <button type="button" className="btn-danger" onClick={() => setConfirming(true)}>Excluir</button>
          )}
        </div>
      ) : null}
    </div>
  );
}
