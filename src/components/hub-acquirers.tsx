import { setPixRouteAction } from '@/app/login/hub/actions';
import { LOW_RATE, type AcquirerHealth } from '@/lib/domain/pix-route';
import { formatBRL } from '@/lib/util';
import { Empty } from './ui';

const pct = (n: number) => `${(n * 100).toFixed(1).replace('.', ',').replace(',0', '')}%`;

function state(r: AcquirerHealth): string {
  if (!r.on) return 'Em manutenção: os sellers não conseguem escolher';
  if (r.rate === null) return 'Ainda sem Pix encerrado';
  if (r.low) return r.few ? `Abaixo de 40%, mas com só ${r.total} Pix` : 'Abaixo de 40%: desligue até arrumar';
  return r.few ? `Só ${r.total} Pix até agora: ainda pode mudar muito` : 'Conversão normal';
}

/** Conversão de cada adquirente nos últimos 30 dias, com o limite de 40% marcado na barra, e o botão de desligar. */
export function HubAcquirers({ list, from }: { list: AcquirerHealth[]; from: 'inicio' | 'config' }) {
  if (!list.length) return <Empty>Nenhuma adquirente configurada.</Empty>;
  const next = (id: string) => list.find((r) => r.on && r.id !== id && r.isDefault) ?? list.find((r) => r.on && r.id !== id);
  return (
    <div className="hub-aq">
      {list.map((r) => {
        const other = next(r.id);
        const hidden = <><input type="hidden" name="route" value={r.id} /><input type="hidden" name="from" value={from} /><input type="hidden" name="on" value={r.on ? '0' : '1'} /></>;
        return (
          <section key={r.id} className={!r.on ? 'off' : r.low ? 'low' : ''}>
            <header><h3>{r.label} <small>{r.institution}{r.isDefault ? ' · padrão' : ''}</small></h3><p>{state(r)}</p></header>
            <p className="rate"><b>{r.rate === null ? '—' : pct(r.rate)}</b><span>{r.total ? `${r.paid} de ${r.total} Pix pagos em 30 dias` : 'sem dados em 30 dias'}</span></p>
            <div className="meter" aria-hidden="true"><i style={{ width: `${(r.rate ?? 0) * 100}%` }} /><u style={{ left: `${LOW_RATE * 100}%` }}>40%</u></div>
            <dl>
              <div><dt>Últimas 24 horas</dt><dd>{r.day.total ? `${pct(r.day.paid / r.day.total)} · ${r.day.paid} de ${r.day.total}` : 'Sem Pix'}</dd></div>
              <div><dt>Vendido em 30 dias</dt><dd>{formatBRL(r.cents)}</dd></div>
            </dl>
            {!r.on ? (
              <form action={setPixRouteAction}>{hidden}<button type="submit" className="btn-sm btn-primary">Ligar de novo</button></form>
            ) : other ? (
              <details>
                <summary className={r.low ? 'strong' : ''}>Desligar para arrumar</summary>
                <p>Quem usa a {r.label} passa na hora para a {other.label} e vê que ela está em manutenção.{other.needsPayer && !r.needsPayer ? ` Na ${other.label}, o comprador precisa informar CPF e e-mail.` : ''}</p>
                <form action={setPixRouteAction}>{hidden}<button type="submit" className="btn-sm btn-danger">Desligar agora</button></form>
              </details>
            ) : <p className="only">É a única ligada. Ligue outra para poder desligar esta.</p>}
          </section>
        );
      })}
    </div>
  );
}
