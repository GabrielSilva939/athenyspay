import { entryContext, readOneTimeSecret, requireAdmin } from '@/lib/auth';
import { isRootAdmin, listAdmins } from '@/lib/domain/admins';
import { countUnprotected } from '@/lib/domain/encryption';
import { backupCodesLeft, deviceName, IDLE_MINUTES, isPasswordOnly, listEntries, listHubSessions, SESSION_HOURS, type EntryResult } from '@/lib/domain/hub';
import { DEVICE_LINK_MINUTES, listDevices } from '@/lib/domain/hub-door';
import { pushConfig } from '@/lib/domain/push';
import { databaseTotals } from '@/lib/domain/admin-metrics';
import { encryptionOn } from '@/lib/vault';
import { emailProviderStatus } from '@/lib/email';
import { CopyButton, SubmitButton } from '@/components/client-ui';
import { ConsumeSecret } from '@/components/consume-secret';
import { HubConfirm } from '@/components/hub-confirm';
import { HubLink } from '@/components/hub-link';
import { HubPush } from '@/components/hub-ui';
import { Empty, Flash, PageHead } from '@/components/ui';
import { formatDateTime } from '@/lib/util';
import { endSessionAction, newBackupCodesAction, newDeviceLinkAction, removeDeviceAction, resetAppAction } from '../../actions';

export const dynamic = 'force-dynamic';

const RESULT: Record<EntryResult, [string, string]> = {
  ok: ['badge-success', 'Entrou'],
  senha: ['badge-danger', 'Senha errada'],
  codigo: ['badge-danger', 'Código errado'],
  sem_acesso: ['badge-danger', 'Sem acesso'],
  sessao: ['badge-danger', 'Outro navegador'],
  escondido: ['badge-danger', 'Bloqueado na porta'],
};

export default async function HubSecurity({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const me = await requireAdmin();
  const sp = await searchParams;
  const [link, devices, here, issued, left, sessions, entries, root, admins, base, unprotected] = await Promise.all([
    readOneTimeSecret('hub_device'), listDevices(), entryContext(false), readOneTimeSecret('backup_codes'), backupCodesLeft(me.id), listHubSessions(), listEntries(), isRootAdmin(me.id), listAdmins(), databaseTotals(), countUnprotected(),
  ]);
  const free = await Promise.all(admins.map(async (a) => ((await isPasswordOnly(a.id)) ? a.id : null)));
  const mine = free.includes(me.id);
  const others = root ? admins.filter((a) => a.id !== me.id && !free.includes(a.id)) : [];
  const noCode = admins.filter((a) => free.includes(a.id) && !a.restricted);
  const push = pushConfig();
  const codes = issued?.split(' ');
  return (
    <>
      <PageHead title="Segurança" description="Quem entrou, de onde, e o que protege este painel." />
      <Flash ok={sp.ok} erro={sp.erro} />
      {codes ? (
        <section className="hub-codes">
          <ConsumeSecret />
          <h2>Guarde seus códigos reserva</h2>
          <p>Se você perder o celular, cada um destes entra uma vez no lugar do código. Eles só aparecem agora.</p>
          <ul>{codes.map((c) => <li key={c}><code>{c}</code></li>)}</ul>
          <CopyButton text={codes.join('\n')} label="Copiar todos" />
        </section>
      ) : null}

      {link ? (
        <HubLink link={link} title="Abra este link no outro aparelho">
          <p>Vale {DEVICE_LINK_MINUTES} minutos e serve uma vez. Depois de liberar, o aparelho ainda pede senha e código.</p>
        </HubLink>
      ) : null}

      <div className="hub-cols">
        <section>
          <h2>Proteção</h2>
          <div className="list-item hub-row"><span><b>Código no celular</b><small>{mine ? 'Você entra só com e-mail e senha, em aparelho liberado.' : `Pedido em toda entrada sua. Restam ${left} códigos reserva.`}{!mine && noCode.length ? ` ${noCode.map((a) => a.name).join(', ')} entra só com e-mail e senha.` : ''}</small></span><span className={`badge ${mine ? 'badge-warn' : 'badge-success'}`}>{mine ? 'Desligado' : 'Ligado'}</span></div>
          <div className="list-item hub-row"><span><b>Tempo da sessão</b><small>Fecha com {IDLE_MINUTES} minutos sem uso ou {SESSION_HOURS} horas</small></span><span className="badge badge-success">Ligado</span></div>
          <div className="list-item hub-row"><span><b>Avisos de entrada, saque e suporte</b><small>{emailProviderStatus().configured ? 'As entradas também vão por e-mail.' : 'Só no aparelho, porque o envio de e-mail ainda não está configurado.'}</small></span><span>{push.configured ? <HubPush publicKey={push.publicKey} /> : <span className="badge badge-warn">Falta configurar</span>}</span></div>
          {mine ? null : <>
          <details className="hub-more"><summary>Criar códigos reserva novos</summary><form action={newBackupCodesAction} className="stack"><HubConfirm userId={me.id} /><SubmitButton className="btn-sm" pendingLabel="Criando…">Criar códigos</SubmitButton></form></details>
          <details className="hub-more"><summary>Troquei de celular</summary><form action={resetAppAction} className="stack"><p>Desliga o aplicativo atual e encerra suas sessões. Na próxima entrada você liga o celular novo.</p><HubConfirm userId={me.id} /><SubmitButton className="btn-sm" pendingLabel="Desligando…">Desligar aplicativo</SubmitButton></form></details>
          </>}
          {others.map((a) => (
            <details className="hub-more" key={a.id}><summary>{a.name} perdeu o celular</summary><form action={resetAppAction} className="stack"><p>Desliga o aplicativo de {a.email}. A pessoa liga outro na próxima entrada.</p><input type="hidden" name="id" value={a.id} /><HubConfirm userId={me.id} /><SubmitButton className="btn-sm" pendingLabel="Desligando…">Desligar aplicativo dessa pessoa</SubmitButton></form></details>
          ))}
        </section>
        <section>
          <h2>Abertas agora</h2>
          {sessions.map((s) => (
            <div className="list-item hub-row" key={s.session_id}>
              <span><b>{s.email}{s.session_id === me.sessionId ? ' (você)' : ''}</b><small>{[deviceName(s.user_agent), s.place, s.ip].filter(Boolean).join(' · ')}<br />Desde {formatDateTime(s.created_at)}</small></span>
              {s.session_id === me.sessionId ? null : <form action={endSessionAction}><input type="hidden" name="id" value={s.session_id.slice(0, 12)} /><SubmitButton className="btn-sm btn-danger" pendingLabel="Encerrando…">Encerrar</SubmitButton></form>}
            </div>
          ))}
          <h2 className="hub-gap">Aparelhos liberados</h2>
          <p className="small muted">Só estes navegadores abrem o painel. Para qualquer outro, a página não existe.</p>
          {devices.map((d) => (
            <div className="list-item hub-row" key={d.id}>
              <span><b>{deviceName(d.user_agent)}{d.id === here.device ? ' (este)' : ''}</b><small>{[d.email, d.place].filter(Boolean).join(', ')}<br />Última entrada em {formatDateTime(d.last_used_at)}</small></span>
              {d.id === here.device ? null : <form action={removeDeviceAction}><input type="hidden" name="id" value={d.id.slice(0, 16)} /><SubmitButton className="btn-sm btn-danger" pendingLabel="Retirando…">Retirar</SubmitButton></form>}
            </div>
          ))}
          <details className="hub-more"><summary>Liberar outro aparelho</summary><form action={newDeviceLinkAction} className="stack"><p>Gera um link para abrir o painel no seu celular ou em outro computador.</p><HubConfirm userId={me.id} /><SubmitButton className="btn-sm" pendingLabel="Gerando…">Gerar link</SubmitButton></form></details>
          <h2 className="hub-gap">Banco de dados</h2>
          <div className="list-item hub-row"><span><b>{base.engine}</b><small>{base.sellers} contas · {base.payments} cobranças · {base.entries} lançamentos</small></span><span className="badge badge-success">Funcionando</span></div>
          <div className="list-item hub-row"><span><b>Criptografia da Athenys</b><small>{!encryptionOn() ? 'Falta criar a chave na Vercel' : unprotected ? `${unprotected} dados antigos para converter, em Configurações` : 'CPF, documentos, chaves e endereços'}</small></span><span className={`badge ${encryptionOn() ? 'badge-success' : 'badge-warn'}`}>{encryptionOn() ? 'Ligada' : 'Desligada'}</span></div>
        </section>
      </div>

      <section className="hub-sec">
        <h2>Entradas e tentativas</h2>
        {entries.length ? (
          <div className="table-wrap">
            <table className="hub-table">
              <thead><tr><th>Quando</th><th>Quem</th><th>Resultado</th><th>Aparelho</th><th>Lugar</th></tr></thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id}>
                    <td>{formatDateTime(e.created_at)}</td>
                    <td>{e.name ?? 'Desconhecido'}<small>{e.email}</small></td>
                    <td><span className={`badge ${RESULT[e.result]?.[0] ?? ''}`}>{RESULT[e.result]?.[1] ?? e.result}</span></td>
                    <td>{deviceName(e.user_agent)}{e.new_device ? <small className="hub-new">Aparelho novo</small> : null}</td>
                    <td>{e.place ?? 'Não informado'}<small>{e.ip}</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>Nenhuma entrada registrada.</Empty>}
      </section>
    </>
  );
}
