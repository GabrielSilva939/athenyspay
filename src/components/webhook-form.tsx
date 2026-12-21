'use client';

import { useMemo, useState } from 'react';
import { CopyButton } from './client-ui';

type Ev = { id: string; label: string; ready?: boolean };

/** Formulário "Adicionar Webhook" no formato da Cakto, com o modelo do dado enviado. */
export function WebhookForm({
  action,
  events,
  soon,
  products,
  samples,
  disabled,
}: {
  action: (fd: FormData) => Promise<void>;
  events: Ev[];
  soon: string[];
  products: { id: string; name: string }[];
  samples: Record<string, string>;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<string[]>(['purchase_approved']);
  const [mode, setMode] = useState<'individual' | 'grouped'>('individual');
  const [showSecret, setShowSecret] = useState(false);
  const sample = useMemo(() => samples[`${chosen.find((c) => samples[`${c}:${mode}`]) ?? 'purchase_approved'}:${mode}`] ?? '', [samples, chosen, mode]);
  const all = chosen.length === events.length;

  if (!open) {
    return (
      <button type="button" className="btn-primary" onClick={() => setOpen(true)} disabled={disabled}>
        + Criar novo webhook
      </button>
    );
  }
  return (
    <div className="wh-modal" role="dialog" aria-modal="true" aria-labelledby="wh-title" onClick={() => setOpen(false)}>
      <form action={action} className="wh-modal-box" onClick={(e) => e.stopPropagation()}>
        <h2 id="wh-title">Adicionar webhook</h2>
        <label>Nome<input name="name" required maxLength={60} placeholder="Ex.: UTMify, área de membros, CRM" /></label>
        <label>URL<input name="url" type="url" required placeholder="https://" /></label>

        <fieldset className="wh-fieldset">
          <legend>Produtos</legend>
          {products.length === 0 ? (
            <p className="small muted">Você ainda não tem produtos. O webhook vale para todas as vendas.</p>
          ) : (
            <>
              <p className="small muted" style={{ marginTop: 0 }}>Deixe tudo desmarcado para receber de todos os produtos.</p>
              <div className="wh-checks">
                {products.map((p) => (
                  <label key={p.id} className="check"><input type="checkbox" name="products" value={p.id} /> {p.name}</label>
                ))}
              </div>
            </>
          )}
        </fieldset>

        <fieldset className="wh-fieldset">
          <legend>Eventos</legend>
          <label className="check">
            <input type="checkbox" checked={all} onChange={() => setChosen(all ? [] : events.map((e) => e.id))} /> <strong>Selecionar todos</strong>
          </label>
          <div className="wh-checks">
            {events.map((e) => (
              <label key={e.id} className="check">
                <input
                  type="checkbox"
                  name="events"
                  value={e.id}
                  checked={chosen.includes(e.id)}
                  onChange={() => setChosen((c) => (c.includes(e.id) ? c.filter((x) => x !== e.id) : [...c, e.id]))}
                />
                {e.label} <span className="mono small muted">{e.id}</span>
                {e.ready === false ? <span className="badge" title="Fica salvo e passa a disparar quando a Athenys gerar esse evento">Em breve</span> : null}
              </label>
            ))}
            {soon.map((s) => (
              <label key={s} className="check wh-soon"><input type="checkbox" disabled /> {s} <span className="badge">Em breve</span></label>
            ))}
          </div>
        </fieldset>

        <label>
          Tipo de disparo
          <select name="mode" value={mode} onChange={(e) => setMode(e.target.value as 'individual' | 'grouped')}>
            <option value="individual">Individual (envia um evento para cada item vendido)</option>
            <option value="grouped">Agrupado (envia um único evento com todos os dados da venda)</option>
          </select>
        </label>

        <div className="wh-model">
          <div className="spread"><span className="small muted">Modelo do dado enviado</span><CopyButton text={sample} label="Copiar" className="btn-sm" /></div>
          <pre>{sample}</pre>
        </div>

        <label>
          Chave secreta do webhook (opcional)
          <span className="row" style={{ gap: 6 }}>
            <input name="secret" type={showSecret ? 'text' : 'password'} maxLength={100} placeholder="Deixe em branco para gerar automaticamente" autoComplete="off" />
            <button type="button" className="btn-sm" onClick={() => setShowSecret((v) => !v)}>{showSecret ? 'Ocultar' : 'Mostrar'}</button>
          </span>
        </label>

        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
          <button type="button" className="btn" onClick={() => setOpen(false)}>Cancelar</button>
          <button type="submit" className="btn-primary" disabled={chosen.length === 0}>Salvar</button>
        </div>
      </form>
    </div>
  );
}
