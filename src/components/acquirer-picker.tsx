'use client';

import { useEffect, useState, useTransition, type CSSProperties } from 'react';

type Route = {
  id: string;
  label: string;
  needsPayer: boolean;
  needsPhone: boolean;
  isDefault: boolean;
  on: boolean;
  stats: { rate: number | null; few: boolean; own: { paid: number; total: number }; seconds: number | null };
};

const TICKS = 72;
const pct = (n: number) => (n * 100).toFixed(1).replace('.', ',').replace(',0', '');

function duration(s: number): string {
  if (s < 60) return `${Math.round(s)} s`;
  const m = Math.floor(s / 60);
  return m < 10 ? `${m} min ${String(Math.round(s % 60)).padStart(2, '0')} s` : `${m} min`;
}

/** Mostrador da conversão: cada traço vale a mesma fatia de 100%, e acende um atrás do outro até a taxa. */
export function Dial({ rate, name }: { rate: number | null; name: string }) {
  const [shown, setShown] = useState(rate);
  useEffect(() => {
    if (rate === null || matchMedia('(prefers-reduced-motion: reduce)').matches) { setShown(rate); return; }
    let frame = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, Math.max(0, t - t0) / 1100);
      setShown(rate * (1 - (1 - k) ** 3));
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [rate]);
  const lit = Math.round((shown ?? 0) * TICKS);
  return (
    <div className="aq-dial" role="img" aria-label={rate === null ? `${name}: sem vendas encerradas ainda` : `${name}: ${pct(rate)}% de conversão nos últimos 30 dias`}>
      <svg viewBox="0 0 200 200" aria-hidden="true">
        {Array.from({ length: TICKS }, (_, i) => (
          <line key={i} x1="100" y1="5" x2="100" y2="19" className={i < lit ? 'lit' : ''} transform={`rotate(${(i * 360) / TICKS} 100 100)`} />
        ))}
      </svg>
      <p>{shown === null ? <b className="none">Sem dados</b> : <b>{pct(shown)}<i>%</i></b>}<span>{shown === null ? 'ainda sem vendas' : 'de conversão'}</span></p>
    </div>
  );
}

/** Uma coluna por adquirente, com a conversão em destaque. O clique em "Usar esta" já vale para as próximas cobranças. */
export function AcquirerPicker({ routes, current, paused, fee, canEdit, choose }: {
  routes: Route[];
  current: string;
  /** A adquirente desta conta, quando a equipe a desligou para arrumar. */
  paused: string | null;
  fee: string;
  canEdit: boolean;
  choose: (id: string) => Promise<{ error: string | null }>;
}) {
  const [active, setActive] = useState(current);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const main = routes.find((r) => r.isDefault);
  const ready = routes.filter((r) => r.on && r.stats.rate !== null && !r.stats.few);
  const best = ready.length > 1 ? ready.reduce((a, b) => (b.stats.rate! > a.stats.rate! ? b : a)) : null;

  function use(r: Route) {
    const before = active;
    setActive(r.id);
    setNote(null);
    start(async () => {
      const res = await choose(r.id).catch(() => ({ error: 'Não foi possível salvar. Confira a internet e tente de novo.' }));
      if (res.error) setActive(before);
      setNote({ ok: !res.error, text: res.error ?? `Pronto. Tudo sai pela ${r.label} a partir de agora, inclusive os links e produtos que já estavam ativos.` });
    });
  }

  return (
    <>
      <div className={`aq${routes.length === 4 ? ' four' : ''}`} style={{ '--n': routes.length } as CSSProperties}>
        {routes.map((r) => {
          const on = r.id === active;
          const { own, few, rate, seconds } = r.stats;
          return (
            <section key={r.id} className={`aq-one${on ? ' on' : r.on ? '' : ' off'}`} aria-label={r.label}>
              <header>
                <h2>{r.label}</h2>
                {!r.on ? <em className="soft">Em manutenção</em> : best?.id === r.id ? <em>Maior conversão</em> : rate !== null && few ? <em className="soft">Poucas vendas ainda</em> : null}
              </header>
              <Dial rate={rate} name={r.label} />
              <dl>
                <div><dt>Na sua conta</dt><dd>{own.total ? `${pct(own.paid / own.total)}%` : 'Sem vendas'}</dd></div>
                <div><dt>Tempo médio até pagar</dt><dd>{seconds === null ? 'Sem vendas' : duration(seconds)}</dd></div>
                <div><dt>Sua taxa</dt><dd>{fee}</dd></div>
                <div><dt>{r.needsPhone ? 'CPF, e-mail e celular' : 'CPF e e-mail'}</dt><dd>{r.needsPayer ? 'Obrigatórios' : 'Opcionais'}</dd></div>
              </dl>
              {!r.on ? (
                <p className="aq-fix">Estamos arrumando esta adquirente. {paused === r.id ? `Enquanto isso, seu Pix sai pela ${routes.find((x) => x.id === active)?.label}, e volta para ela quando ficar pronta.` : 'Ela volta a aparecer para escolha quando ficar pronta.'}</p>
              ) : on ? <p className="aq-on"><i />Em uso</p> : (
                <button type="button" className="btn-primary" disabled={!canEdit || pending} onClick={() => use(r)}>Usar esta</button>
              )}
            </section>
          );
        })}
      </div>
      <p className="aq-note small" role="status">
        {note ? <span className={note.ok ? 'aq-ok' : 'aq-bad'}>{note.text}</span> : !canEdit ? 'Só o dono ou um administrador da conta pode trocar de adquirente.' : null}
      </p>
      <p className="aq-note small muted">
        Conversão é quantos Pix gerados foram pagos nos últimos 30 dias, somando todas as contas da Athenys.
        {main && !main.needsPayer && routes.some((r) => r.on && r.needsPayer) ? ` Só na API: se o seu site não enviar os dados que a adquirente exige do comprador, a cobrança sai pela ${main.label}, para você não perder a venda.` : ''}
      </p>
    </>
  );
}
