'use client';

import { useState, useTransition } from 'react';

type Route = { id: string; label: string; needsPayer: boolean; isDefault: boolean };

/** Altura de cada caminho no desenho, em % da área. Com uma rota só, a linha é reta. */
const laneY = (i: number, n: number) => (n === 1 ? 50 : 18 + (64 * i) / (n - 1));

/** O caminho do Pix desenhado: a rota escolhida acende, e os pulsos correm por ela do checkout até o saldo. */
export function PixRouteForm({ routes, current, fee, canEdit, choose }: {
  routes: Route[];
  current: string;
  fee: string;
  canEdit: boolean;
  choose: (route: string) => Promise<{ error: string | null }>;
}) {
  const [active, setActive] = useState(current);
  const [picked, setPicked] = useState(current);
  const [side, setSide] = useState('sw-up');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const route = routes.find((r) => r.id === picked) ?? routes[0];
  const fallback = routes.find((r) => r.isDefault);

  function pick(id: string) {
    const at = (x: string) => routes.findIndex((r) => r.id === x);
    setSide(at(id) >= at(picked) ? 'sw-next' : 'sw-prev');
    setPicked(id);
    setNote(null);
  }

  function save() {
    start(async () => {
      const r = await choose(route.id).catch(() => ({ error: 'Não foi possível salvar. Confira a internet e tente de novo.' }));
      if (!r.error) setActive(route.id);
      setNote({ ok: !r.error, text: r.error ?? `Pronto. As próximas cobranças saem pela ${route.label}.` });
    });
  }

  return (
    <div className="rt">
      <div className="rt-map" role="radiogroup" aria-label="Rota do Pix">
        <b className="rt-end">Seu checkout</b>
        <div className="rt-lanes">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {[...routes].sort((a, b) => Number(a.id === picked) - Number(b.id === picked)).map((r) => {
              const y = laneY(routes.indexOf(r), routes.length);
              const d = `M0 50 C16 50 14 ${y} 30 ${y} H70 C86 ${y} 84 50 100 50`;
              return (
                <g key={r.id} className={r.id === picked ? 'on' : ''}>
                  <path d={d} />
                  <path d={d} className="run" />
                </g>
              );
            })}
          </svg>
          {routes.map((r, i) => (
            <label key={r.id} className={r.id === picked ? 'on' : ''} style={{ top: `${laneY(i, routes.length)}%` }}>
              <input type="radio" name="rota" value={r.id} checked={r.id === picked} onChange={() => pick(r.id)} />
              {r.label}
            </label>
          ))}
        </div>
        <b className="rt-end">Seu saldo</b>
      </div>

      <div key={route.id} className={side}>
        <h2>{route.label} {active === route.id ? <span className="badge badge-success">Em uso</span> : null}</h2>
        <dl className="cb-facts">
          <div><dt>Sua taxa</dt><dd>{fee}</dd></div>
          <div><dt>Confirmação</dt><dd>Automática, assim que o Pix cai</dd></div>
          <div><dt>CPF e e-mail do comprador</dt><dd>{route.needsPayer ? 'Obrigatórios, o checkout pede' : 'Só se você pedir no checkout'}</dd></div>
          {route.needsPayer && fallback && fallback.id !== route.id ? (
            <div><dt>Sem esses dados</dt><dd>Sai pela {fallback.label}, sem perder a venda</dd></div>
          ) : null}
        </dl>
      </div>

      <div className="rt-save">
        {canEdit ? (
          <button type="button" className="btn-primary" disabled={pending || active === route.id} onClick={save}>
            {pending ? 'Salvando…' : active === route.id ? 'Rota em uso' : `Usar a ${route.label}`}
          </button>
        ) : <span className="small muted">Só o dono ou um administrador da conta pode trocar a rota.</span>}
        <span role="status" className={`small ${note ? (note.ok ? 'rt-ok' : 'rt-bad') : 'muted'}`}>{note?.text ?? 'O Pix que já foi gerado continua na rota em que nasceu.'}</span>
      </div>
    </div>
  );
}
