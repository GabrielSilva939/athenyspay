'use client';

import { useEffect, useRef, useState, useTransition } from 'react';

/** Peças usadas pelos dois checkouts: o padrão e o de produto físico. */

export type PreviewCoupon = (code: string, bumpIds: string[], quantity?: number) => Promise<{ ok: true; code: string; discountCents: number; label: string } | { ok: false; error: string }>;

export const brl = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function maskPhone(v: string) {
  let d = v.replace(/\D/g, '');
  // Preenchimento automático costuma trazer o +55 junto.
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2);
  d = d.slice(0, 11);
  if (d.length <= 2) return d ? `(${d}` : '';
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

export function maskDocument(v: string) {
  const d = v.replace(/\D/g, '').slice(0, 14);
  if (d.length <= 11) {
    return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
  }
  return d.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2');
}

/** Cupom do checkout. O desconto é conferido de novo no servidor quando as ofertas ou a quantidade mudam. */
export function useCoupon(preview: PreviewCoupon, bumpIds: string[], quantity = 1) {
  const [code, setCode] = useState('');
  const [applied, setApplied] = useState<{ code: string; discountCents: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [checking, start] = useTransition();

  function apply(value: string, quiet = false) {
    if (!quiet) setMessage(null);
    start(async () => {
      const r = await preview(value, bumpIds, quantity);
      if (r.ok) {
        setApplied({ code: r.code, discountCents: r.discountCents });
        if (!quiet) setMessage(`Cupom ${r.code} aplicado.`);
      } else {
        setApplied(null);
        setMessage(r.error);
      }
    });
  }

  const key = `${quantity}|${bumpIds.join(',')}`;
  const last = useRef(key);
  useEffect(() => {
    if (last.current === key) return;
    last.current = key;
    if (applied) apply(applied.code, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return {
    code,
    applied,
    message,
    checking,
    change(v: string) {
      setCode(v.toUpperCase());
      setApplied(null);
      setMessage(null);
    },
    apply: () => apply(code),
    use(v: string) {
      setCode(v);
      apply(v);
    },
  };
}

/** Promoção de saída: abre uma vez por visita quando o mouse sai pela parte de cima da página. */
export function ExitPopup({ linkId, promo, onAccept }: { linkId: string; promo: { title: string; code: string }; onAccept: (code: string) => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const key = `ath_exit_${linkId}`;
    const onLeave = (e: MouseEvent) => {
      if (e.clientY > 0) return;
      document.removeEventListener('mouseout', onLeave);
      try {
        if (sessionStorage.getItem(key) === '1') return;
        sessionStorage.setItem(key, '1');
      } catch {
        /* sem armazenamento */
      }
      setOpen(true);
    };
    document.addEventListener('mouseout', onLeave);
    return () => document.removeEventListener('mouseout', onLeave);
  }, [linkId]);
  if (!open) return null;
  return (
    <div className="ck-modal" role="dialog" aria-modal="true" aria-labelledby="ck-exit-title">
      <div className="ck-modal-box">
        <div className="ck-kicker">Antes de sair</div>
        <h2 id="ck-exit-title" className="ck-title">{promo.title}</h2>
        <p className="ck-desc">Use o cupom <b className="mono">{promo.code}</b> e garanta o desconto agora.</p>
        <button type="button" className="ck-submit" onClick={() => { setOpen(false); onAccept(promo.code); }}>Quero o desconto</button>
        <button type="button" className="ck-link" onClick={() => setOpen(false)}>Não, obrigado</button>
      </div>
    </div>
  );
}
