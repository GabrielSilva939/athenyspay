'use client';

import Form from 'next/form';
import Link from 'next/link';
import { useState } from 'react';
import { refundAction } from '@/app/dashboard/actions';
import { SubmitButton } from './client-ui';
import { useDismiss } from './use-dismiss';

/** Escolha do período: atalhos prontos ou datas. */
export function PeriodMenu({ label, options, hidden, de, ate }: {
  label: string;
  options: { label: string; href: string; on: boolean }[];
  /** Filtros atuais, mantidos ao enviar as datas. */
  hidden: { name: string; value: string }[];
  de: string;
  ate: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  return (
    <div className="lk-menu" ref={ref}>
      <button type="button" className="cb-period" aria-expanded={open} onClick={() => setOpen(!open)}>{label}<i aria-hidden="true">▾</i></button>
      {open ? (
        <div className="lk-pop cb-pop">
          {options.map((o) => <Link key={o.label} href={o.href} className={o.on ? 'on' : ''} aria-current={o.on ? 'true' : undefined} onClick={() => setOpen(false)}>{o.label}</Link>)}
          <Form key={`${de}|${ate}`} onSubmit={() => setOpen(false)} action="/dashboard/cobrancas">
            {hidden.map((h) => <input key={h.name} type="hidden" name={h.name} value={h.value} />)}
            <label>De<input type="date" name="de" defaultValue={de} /></label>
            <label>Até<input type="date" name="ate" defaultValue={ate} /></label>
            <button type="submit" className="btn-sm">Aplicar datas</button>
          </Form>
        </div>
      ) : null}
    </div>
  );
}

/** Reembolso em dois passos, porque não dá para desfazer. */
export function RefundButton({ id, amount }: { id: string; amount: string }) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  return (
    <div className="lk-menu" ref={ref}>
      <button type="button" className="btn-danger" aria-expanded={open} onClick={() => setOpen(!open)}>Reembolsar</button>
      {open ? (
        <div className="lk-pop cb-refund">
          <form action={refundAction}>
            <input type="hidden" name="id" value={id} />
            <p>Marcar <strong>{amount}</strong> como reembolsado? O valor sai do seu saldo na Athenys e não dá para desfazer. O Pix de volta para o cliente ainda não é automático: a devolução é feita à parte.</p>
            <SubmitButton className="btn-danger btn-sm" pendingLabel="Registrando…">Sim, registrar reembolso</SubmitButton>
          </form>
        </div>
      ) : null}
    </div>
  );
}
