import { nameRouteAction, setPixRouteAction } from '@/app/login/hub/actions';
import { LOW_RATE, type AcquirerHealth } from '@/lib/domain/pix-route';
import { formatBRL } from '@/lib/util';
import { Dial } from './acquirer-picker';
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
export function HubAcquirers({ list, from }: { list: AcquirerHealth[]; from: 'inicio' | 'config' | 'rotas' }) {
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
              <h3>{r.institution}<small>{r.label}{r.isDefault ? ' · padrão' : ''}{from === 'rotas' ? ` · ${r.merchants} ${r.merchants === 1 ? 'conta' : 'contas'}` : ''}</small></h3>
              <b className={r.rate === null ? 'none' : undefined}>{r.rate === null ? 'Sem dados' : pct(r.rate)}</b>
            </header>
            <div className="meter" aria-hidden="true"><i style={{ width: `${(r.rate ?? 0) * 100}%` }} /><u style={{ left: `${LOW_RATE * 100}%` }} /></div>
            <p className="state">{state(r)}</p>
            <p>{r.total ? `${r.paid} de ${r.total} Pix pagos em 30 dias, ${formatBRL(r.cents)}` : 'Nenhum Pix encerrado em 30 dias'}{r.day.total ? ` · 24 horas: ${pct(r.day.paid / r.day.total)}` : ''}</p>
            {r.failures.total ? <p className="refused">Recusou {r.failures.total === 1 ? '1 venda' : `${r.failures.total} vendas`} em 24 horas. {r.failures.saved === r.failures.total ? 'A próxima da fila salvou todas.' : `A próxima da fila salvou ${r.failures.saved}, e ${r.failures.total - r.failures.saved} se ${r.failures.total - r.failures.saved === 1 ? 'perdeu' : 'perderam'}.`}</p> : null}
            {!r.on ? (
              <form action={setPixRouteAction}>{hidden}<button type="submit" className="btn-sm btn-primary">{r.isNew ? 'Ligar para os sellers' : 'Ligar de novo'}</button></form>
            ) : other ? (
              <details>
                <summary className={r.low ? 'strong' : ''}>Desligar para arrumar</summary>
                <p>Quem usa a {r.institution} passa na hora para a próxima rota liberada na conta dele, em geral a {other.institution}, e vê a {r.label} em manutenção. Conta que só tem esta rota fica sem Pix até você ligar de novo.{(other.needsPayer && !r.needsPayer) || (other.needsPhone && !r.needsPhone) ? ` Na ${other.institution}, o comprador precisa informar CPF${other.needsPhone ? ', e-mail e celular' : ' e e-mail'}.` : ''}</p>
                <form action={setPixRouteAction}>{hidden}<button type="submit" className="btn-sm btn-danger">Desligar agora</button></form>
              </details>
            ) : <p className="only">É a única ligada. Ligue outra para poder desligar esta.</p>}
            {from === 'rotas' ? (
              <details>
                <summary>Mudar o nome</summary>
                <form action={nameRouteAction} className="row"><input type="hidden" name="route" value={r.id} /><input name="nick" defaultValue={r.nick} maxLength={30} placeholder="Como está no parceiro" aria-label={`Nome da ${r.institution}`} /><button type="submit" className="btn-sm">Salvar</button></form>
              </details>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}

/** Um card pequeno por adquirente, com a conversão dentro do mostrador. O clique abre os detalhes e o botão de desligar. */
export function HubAcquirerCards({ list }: { list: AcquirerHealth[] }) {
  if (!list.length) return null;
  return (
    <section className="hb-acq" aria-label="Adquirentes">
      {list.map((r) => {
        const low = r.on && r.low && !r.few;
        return (
          <button key={r.id} type="button" popoverTarget="hb-aq" className={!r.on ? 'off' : low ? 'low' : ''}>
            <Dial rate={r.rate} name={r.institution} />
            <span>
              <b>{r.institution}</b>
              <small>{r.label}{r.isDefault ? ' · padrão' : ''}</small>
              <small className="state">{!r.on ? (r.isNew ? 'Ainda não ligada' : 'Desligada') : low ? 'Abaixo de 40%' : 'Ligada'}</small>
              {r.total ? <small>{r.paid.toLocaleString('pt-BR')} de {r.total.toLocaleString('pt-BR')} Pix pagos</small> : null}
            </span>
          </button>
        );
      })}
      <div id="hb-aq" popover="auto">
        <h2>Adquirentes</h2>
        <p className="small">Quantos Pix de cada uma foram pagos nos últimos 30 dias.</p>
        <HubAcquirers list={list} from="inicio" />
      </div>
    </section>
  );
}
