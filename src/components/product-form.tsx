'use client';

import { useState } from 'react';

export type ProductDefaults = {
  id?: string;
  kind?: 'digital' | 'physical';
  name?: string;
  description?: string | null;
  price?: string;
  imageUrl?: string | null;
  accessUrl?: string | null;
  accessNote?: string | null;
  sku?: string | null;
  stock?: number | null;
  shipping?: string;
  weight?: number | null;
};

/** Formulário de produto. O tipo (físico ou digital) muda os campos; depois de criado não muda mais. */
export function ProductForm({
  action,
  defaults = {},
  submitLabel,
  disabled,
}: {
  action: (fd: FormData) => void | Promise<void>;
  defaults?: ProductDefaults;
  submitLabel: string;
  disabled?: boolean;
}) {
  const [kind, setKind] = useState<'digital' | 'physical'>(defaults.kind ?? 'digital');
  const editing = !!defaults.id;
  return (
    <form action={action} className="stack">
      {defaults.id ? <input type="hidden" name="id" value={defaults.id} /> : null}
      <input type="hidden" name="kind" value={kind} />
      {!editing ? (
        <div className="kind-pick" role="radiogroup" aria-label="Tipo de produto">
          {(['digital', 'physical'] as const).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} className={`kind-opt${kind === k ? ' on' : ''}`} onClick={() => setKind(k)}>
              <strong>{k === 'digital' ? 'Digital' : 'Físico'}</strong>
              <small>{k === 'digital' ? 'Curso, e-book, mentoria, acesso' : 'Enviado pelo correio ou transportadora'}</small>
            </button>
          ))}
        </div>
      ) : null}
      <label>Nome do produto<input name="name" required minLength={2} maxLength={100} defaultValue={defaults.name ?? ''} placeholder={kind === 'digital' ? 'Curso Athenys Pro' : 'Camiseta Athenys'} /></label>
      <label>Descrição (opcional)<textarea name="description" maxLength={600} defaultValue={defaults.description ?? ''} placeholder="O que o cliente recebe" /></label>
      <div className="form-row">
        <label>Preço (R$)<input name="price" required inputMode="decimal" defaultValue={defaults.price ?? ''} placeholder="197,00" /></label>
        <label>Imagem (link https, opcional)<input name="imageUrl" type="url" maxLength={500} defaultValue={defaults.imageUrl ?? ''} placeholder="https://…/capa.jpg" /></label>
      </div>
      {kind === 'digital' ? (
        <>
          <label>Link de acesso (aparece depois do pagamento)<input name="accessUrl" type="url" maxLength={500} defaultValue={defaults.accessUrl ?? ''} placeholder="https://membros.seusite.com" /></label>
          <label>Instruções de acesso (opcional)<input name="accessNote" maxLength={400} defaultValue={defaults.accessNote ?? ''} placeholder="Use o e-mail da compra para entrar." /></label>
        </>
      ) : (
        <>
          <div className="form-row">
            <label>Frete fixo (R$, vazio = grátis)<input name="shipping" inputMode="decimal" defaultValue={defaults.shipping ?? ''} placeholder="19,90" /></label>
            <label>Estoque (vazio = ilimitado)<input name="stock" inputMode="numeric" defaultValue={defaults.stock ?? ''} placeholder="100" /></label>
          </div>
          <div className="form-row">
            <label>SKU (opcional)<input name="sku" maxLength={40} defaultValue={defaults.sku ?? ''} placeholder="CAM-PRETA-M" /></label>
            <label>Peso em gramas (opcional)<input name="weight" inputMode="numeric" defaultValue={defaults.weight ?? ''} placeholder="300" /></label>
          </div>
        </>
      )}
      <button className="btn-primary" type="submit" disabled={disabled}>{submitLabel}</button>
    </form>
  );
}
