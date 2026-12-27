'use client';

import { useState, type ReactNode } from 'react';
import { SubmitButton } from './client-ui';
import { useDismiss } from './use-dismiss';

/** Botão que pede confirmação antes de enviar o formulário. Para ações que não dá para desfazer. */
export function ConfirmSubmit({ action, fields, label, question, confirm, pendingLabel }: {
  action: (fd: FormData) => void | Promise<void>;
  fields: Record<string, string>;
  label: ReactNode;
  question: string;
  confirm: string;
  pendingLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  return (
    <div className="lk-menu" ref={ref}>
      <button type="button" className="btn-sm btn-danger" aria-expanded={open} onClick={() => setOpen(!open)}>{label}</button>
      {open ? (
        <div className="lk-pop cb-refund">
          <form action={action}>
            {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
            <p>{question}</p>
            <SubmitButton className="btn-danger btn-sm" pendingLabel={pendingLabel}>{confirm}</SubmitButton>
          </form>
        </div>
      ) : null}
    </div>
  );
}
