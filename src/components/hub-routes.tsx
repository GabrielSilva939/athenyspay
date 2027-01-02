'use client';

import { useActionState, useEffect, useState } from 'react';
import type { AccountRoutes, RouteOption } from '@/lib/domain/pix-route';

type Result = { ok?: string; erro?: string };
type Action = (prev: Result, fd: FormData) => Promise<Result>;

/** Rotas que a conta pode usar, com a principal entre elas. Os campos vão no formulário em volta, ou no de `form`. */
export function RoutePick({ options, granted, primary, onChange, form, name }: {
  options: RouteOption[]; granted: string[]; primary: string; onChange: (granted: string[], primary: string) => void; form?: string; name: string;
}) {
  const toggle = (p: string) => {
    const next = granted.includes(p) ? granted.filter((x) => x !== p) : options.map((o) => o.provider).filter((x) => x === p || granted.includes(x));
    onChange(next, next.includes(primary) ? primary : '');
  };
  return (
    <>
      <span className="rt-chips" role="group" aria-label={`Rotas de ${name}`}>
        {options.map((o) => (
          <button key={o.provider} type="button" aria-pressed={granted.includes(o.provider)} onClick={() => toggle(o.provider)} title={o.on ? o.label : `${o.label}, desligada para todos agora`} className={o.on ? undefined : 'wait'}>{o.name}</button>
        ))}
      </span>
      {granted.map((p) => <input key={p} type="hidden" name="routes" value={p} form={form} />)}
      {granted.length > 1 ? (
        <label className="rt-main">Principal
          <select name="primary" form={form} value={primary} onChange={(e) => onChange(granted, e.target.value)}>
            <option value="">Automática</option>
            {options.filter((o) => granted.includes(o.provider)).map((o) => <option key={o.provider} value={o.provider}>{o.name}</option>)}
          </select>
        </label>
      ) : null}
    </>
  );
}

/** Rotas de uma conta, editadas no lugar: marca, salva e já vale para a próxima cobrança. */
export function RouteForm({ action, id, name, options, routes }: { action: Action; id: string; name: string; options: RouteOption[]; routes: AccountRoutes }) {
  const [state, submit, pending] = useActionState(action, {});
  const saved = routes.granted.join();
  const [value, setValue] = useState({ granted: routes.granted, primary: routes.primary });
  // O servidor devolve o que gravou: a tela acompanha, inclusive se a outra pessoa mudou.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setValue({ granted: routes.granted, primary: routes.primary }), [saved, routes.primary]);
  const changed = value.granted.join() !== saved || value.primary !== routes.primary;
  const works = value.granted.some((p) => options.find((o) => o.provider === p)?.on);
  return (
    <form action={submit} className="rt">
      <input type="hidden" name="id" value={id} />
      <RoutePick options={options} granted={value.granted} primary={value.primary} name={name} onChange={(granted, primary) => setValue({ granted, primary })} />
      {changed ? <button type="submit" className="btn-sm btn-primary" disabled={pending}>{pending ? 'Salvando…' : 'Salvar'}</button> : state.ok ? <span className="fee-msg ok" role="status">{state.ok}</span> : null}
      {works ? null : <span className="rt-none">{value.granted.length ? 'Sem Pix: as rotas marcadas estão desligadas' : 'Sem Pix: marque uma rota'}</span>}
      {state.erro && changed && !pending ? <span className="fee-msg erro" role="alert">{state.erro}</span> : null}
    </form>
  );
}

const reais = (cents: number | null) => (cents === null ? '' : (cents / 100).toFixed(2).replace('.', ','));

/** Taxa de saque em reais. Com `standard`, o campo vazio volta para a taxa padrão. */
export function WithdrawalFeeForm({ action, id, cents, standard, name, field = 'withdrawal_fee', label = 'Taxa de saque' }: { action: Action; id?: string; cents: number | null; standard?: number; name: string; field?: string; label?: string }) {
  const [state, submit, pending] = useActionState(action, {});
  const saved = reais(cents);
  const [value, setValue] = useState(saved);
  useEffect(() => setValue(saved), [saved]);
  const changed = value.trim() !== saved;
  return (
    <form action={submit} className="fee">
      {id ? <input type="hidden" name="id" value={id} /> : null}
      <span className="fee-in"><i>R$</i><input name={field} required={standard === undefined} inputMode="decimal" aria-label={`${label} de ${name}`} placeholder={standard === undefined ? undefined : reais(standard)} value={value} onChange={(e) => setValue(e.target.value)} /></span>
      {changed ? <button type="submit" className="btn-sm btn-primary" disabled={pending}>{pending ? 'Salvando…' : 'Salvar'}</button>
        : <span className={`fee-msg${state.ok ? ' ok' : ''}`} role="status">{state.ok ?? (standard === undefined ? '' : cents === null ? 'Padrão' : 'Só desta loja')}</span>}
      {state.erro && changed && !pending ? <span className="fee-msg erro" role="alert">{state.erro}</span> : null}
    </form>
  );
}
