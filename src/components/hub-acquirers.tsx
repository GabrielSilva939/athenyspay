import { setPixRouteAction } from '@/app/login/hub/actions';
import { LOW_RATE, type AcquirerHealth } from '@/lib/domain/pix-route';
import { formatBRL } from '@/lib/util';
import { Empty } from './ui';

const pct = (n: number) => `${(n * 100).toFixed(1).replace('.', ',').replace(',0', '')}%`;

function state(r: AcquirerHealth): string {
  if (r.isNew) return 'Nova: os sellers só veem depois que você ligar';
  if (!r.on) return 'Desligada: os sellers veem "Em manutenção"';
  if (r.rate === null) return 'Ainda sem vendas para medir';
  if (r.low) return r.few ? `Abaixo de 40%, mas com só ${r.total} Pix` : 'Abaixo de 40%: desligue até arrumar';
  return r.few ? `Só ${r.total} Pix até agora: ainda pode mudar muito` : 'Conversão normal, acima de 40%';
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
            <header>
              <h3>{r.institution}<small>{r.label}{r.isDefault ? ' · padrão' : ''}</small></h3>
              <b>{r.rate === null ? 'Sem dados' : pct(r.rate)}</b>
            </header>
            <div className="meter" aria-hidden="true"><i style={{ width: `${(r.rate ?? 0) * 100}%` }} /><u style={{ left: `${LOW_RATE * 100}%` }} /></div>
            <p className="state">{state(r)}</p>
            <p>{r.total ? `${r.paid} de ${r.total} Pix pagos em 30 dias, ${formatBRL(r.cents)}` : 'Nenhum Pix encerrado em 30 dias'}{r.day.total ? ` · 24 horas: ${pct(r.day.paid / r.day.total)}` : ''}</p>
            {!r.on ? (
              <form action={setPixRouteAction}>{hidden}<button type="submit" className="btn-sm btn-primary">{r.isNew ? 'Ligar para os sellers' : 'Ligar de novo'}</button></form>
            ) : other ? (
              <details>
                <summary className={r.low ? 'strong' : ''}>Desligar para arrumar</summary>
                <p>Quem usa a {r.institution} passa na hora para a {other.institution} e vê a {r.label} em manutenção.{(other.needsPayer && !r.needsPayer) || (other.needsPhone && !r.needsPhone) ? ` Na ${other.institution}, o comprador precisa informar CPF${other.needsPhone ? ', e-mail e celular' : ' e e-mail'}.` : ''}</p>
                <form action={setPixRouteAction}>{hidden}<button type="submit" className="btn-sm btn-danger">Desligar agora</button></form>
              </details>
            ) : <p className="only">É a única ligada. Ligue outra para poder desligar esta.</p>}
          </section>
        );
      })}
    </div>
  );
}

/** Esteira das adquirentes embaixo do gráfico. Para com o mouse em cima, e o clique abre a conversão e o botão de desligar. */
export function HubAcquirersBelt({ list }: { list: AcquirerHealth[] }) {
  if (!list.length) return null;
  // Poucas adquirentes não enchem a tela: a lista se repete até ficar comprida o bastante para correr.
  const row = Array.from({ length: Math.ceil(6 / list.length) }, () => list).flat();
  return (
    <section className="hb-belt" aria-label="Adquirentes">
      <div className="hb-track" style={{ animationDuration: `${row.length * 6}s` }}>
        {[0, 1].map((half) => (
          <div key={half} aria-hidden={half > 0 || undefined}>
            {row.map((r, i) => {
              const copy = half > 0 || i >= list.length;
              const low = r.on && r.low && !r.few;
              return (
                <button key={i} type="button" popoverTarget="hb-aq" className={!r.on ? 'off' : low ? 'low' : ''} tabIndex={copy ? -1 : undefined} aria-hidden={copy || undefined}>
                  <span><b>{r.institution}</b><small>{r.label}</small></span>
                  <span><strong className={r.rate === null ? 'none' : ''}>{r.rate === null ? 'Sem vendas' : `${Math.round(r.rate * 100)}%`}</strong><small>{!r.on ? (r.isNew ? 'Ainda não ligada' : 'Desligada') : low ? 'Abaixo de 40%' : r.rate === null ? 'em 30 dias' : 'de conversão'}</small></span>
                  {r.total ? <span className="more"><b>{formatBRL(r.cents)}</b><small>{r.paid.toLocaleString('pt-BR')} de {r.total.toLocaleString('pt-BR')} Pix em 30 dias</small></span> : null}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div id="hb-aq" popover="auto">
        <h2>Adquirentes</h2>
        <p className="small">Quantos Pix de cada uma foram pagos nos últimos 30 dias.</p>
        <HubAcquirers list={list} from="inicio" />
      </div>
    </section>
  );
}
