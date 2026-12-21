'use client';

import { useState } from 'react';
import { appById } from '@/lib/apps-catalog';

type Ev = { id: string; label: string; ready: boolean };

/** Modal "Adicionar <App>" no formato da Cakto: Nome, URL, Produtos, Eventos e os campos próprios do app. */
export function AppForm({
  appId,
  action,
  events,
  products,
  disabled,
}: {
  appId: string;
  action: (fd: FormData) => Promise<void>;
  events: Ev[];
  products: { id: string; name: string }[];
  disabled: boolean;
}) {
  const app = appById(appId)!;
  const options = (app.events ?? []).map((id) => events.find((e) => e.id === id) ?? { id, label: id, ready: false });
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<string[]>(options.filter((e) => e.ready).map((e) => e.id));
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const [prodOpen, setProdOpen] = useState(false);
  const [evOpen, setEvOpen] = useState(false);
  const [prods, setProds] = useState<string[]>([]);
  const all = options.length > 0 && chosen.length === options.length;

  if (!open) {
    return (
      <button type="button" className="btn-primary" onClick={() => setOpen(true)} disabled={disabled}>
        + Adicionar
      </button>
    );
  }
  return (
    <div className="wh-modal" role="dialog" aria-modal="true" aria-labelledby="app-title" onClick={() => setOpen(false)}>
      <form action={action} className="wh-modal-box app-modal" onClick={(e) => e.stopPropagation()}>
        <input type="hidden" name="app" value={app.id} />
        <h2 id="app-title">Adicionar {app.name === app.name.toLowerCase() ? app.name[0].toUpperCase() + app.name.slice(1) : app.name}</h2>

        <label className="app-float">
          <span>Nome</span>
          <input name="name" required maxLength={60} placeholder="Digite o nome da integração" />
        </label>
        {app.url ? (
          <label className="app-float">
            <span>URL</span>
            <input name="url" type="url" required placeholder="https://" />
          </label>
        ) : null}

        <div className="app-select">
          <button type="button" className="app-select-btn" onClick={() => setProdOpen((v) => !v)} aria-expanded={prodOpen}>
            <span className={prods.length ? '' : 'muted'}>
              {prods.length ? products.filter((p) => prods.includes(p.id)).map((p) => p.name).join(', ') : 'Selecione os produtos'}
            </span>
            <span aria-hidden>▾</span>
          </button>
          {prodOpen ? (
            <div className="app-select-list">
              {products.length === 0 ? <p className="small muted">Sem produtos ainda. A integração vale para todas as vendas.</p> : null}
              {products.map((p) => (
                <label key={p.id} className="check">
                  <input
                    type="checkbox"
                    checked={prods.includes(p.id)}
                    onChange={() => setProds((c) => (c.includes(p.id) ? c.filter((x) => x !== p.id) : [...c, p.id]))}
                  />
                  {p.name}
                </label>
              ))}
              {products.length ? <p className="small muted" style={{ margin: '6px 0 0' }}>Nenhum marcado = todos os produtos.</p> : null}
            </div>
          ) : null}
          {prods.map((id) => <input key={id} type="hidden" name="products" value={id} />)}
        </div>

        {options.length ? (
          <div className="app-select">
            <button type="button" className="app-select-btn" onClick={() => setEvOpen((v) => !v)} aria-expanded={evOpen}>
              <span className={chosen.length ? '' : 'muted'}>
                {chosen.length ? `${chosen.length} evento${chosen.length > 1 ? 's' : ''} selecionado${chosen.length > 1 ? 's' : ''}` : 'Selecione os eventos'}
              </span>
              <span aria-hidden>▾</span>
            </button>
            {evOpen ? (
              <div className="app-select-list">
                <label className="check">
                  <input type="checkbox" checked={all} onChange={() => setChosen(all ? [] : options.map((e) => e.id))} /> Selecionar todos
                </label>
                {options.map((e) => (
                  <label key={e.id} className="check">
                    <input
                      type="checkbox"
                      checked={chosen.includes(e.id)}
                      onChange={() => setChosen((c) => (c.includes(e.id) ? c.filter((x) => x !== e.id) : [...c, e.id]))}
                    />
                    {e.label}
                    {!e.ready ? <span className="badge" title="Fica salvo e passa a disparar quando a Athenys gerar esse evento">Em breve</span> : null}
                  </label>
                ))}
              </div>
            ) : null}
            {chosen.map((id) => <input key={id} type="hidden" name="events" value={id} />)}
          </div>
        ) : null}

        {app.fields.map((f) => (
          <label key={f.key} className="app-float">
            <span>{f.label}</span>
            <span className="app-secret">
              <input
                name={`f_${f.key}`}
                type={f.secret && !shown[f.key] ? 'password' : 'text'}
                required={f.required}
                maxLength={300}
                autoComplete="off"
                placeholder={f.placeholder ?? `Digite o ${f.label.replace(/ \(opcional\)$/, '')}`}
              />
              {f.secret ? (
                <button type="button" className="btn-sm" onClick={() => setShown((s) => ({ ...s, [f.key]: !s[f.key] }))} aria-label={shown[f.key] ? 'Ocultar' : 'Mostrar'}>
                  {shown[f.key] ? 'Ocultar' : 'Mostrar'}
                </button>
              ) : null}
            </span>
            {f.help ? <small className="muted">{f.help}</small> : null}
          </label>
        ))}

        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
          <button type="button" className="btn" onClick={() => setOpen(false)}>Cancelar</button>
          <button type="submit" className="btn-primary" disabled={options.length > 0 && chosen.length === 0}>Salvar</button>
        </div>
      </form>
    </div>
  );
}
