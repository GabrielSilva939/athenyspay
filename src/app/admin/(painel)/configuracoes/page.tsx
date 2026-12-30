import { requireAdmin } from '@/lib/auth';
import { getSettings, simulationEnabled } from '@/lib/domain/settings';
import { platformPixRoutes } from '@/lib/domain/pix-route';
import { emailProviderStatus } from '@/lib/email';
import { encryptionOn } from '@/lib/vault';
import { countUnprotected } from '@/lib/domain/encryption';
import { protectDataAction, saveSettingsAction, setPixRouteAction } from '../../actions';
import { Flash, PageHead } from '@/components/ui';

export const dynamic = 'force-dynamic';

export default async function AdminSettings({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const [s, routes, unprotected] = await Promise.all([getSettings(), platformPixRoutes(), countUnprotected()]);
  const protectedOn = encryptionOn();
  const feeBps = s.defaultFeeBps;
  const email = emailProviderStatus();

  return (
    <>
      <PageHead title="Configurações da plataforma" description="Valores padrão aplicados a novos lojistas e parâmetros globais." />
      <Flash ok={sp.ok} erro={sp.erro} />

      <div className="grid grid-2">
        <div className="card">
          <h2>Geral</h2>
          <form action={saveSettingsAction} className="stack">
            <label>
              Nome da plataforma
              <input name="platform_name" required defaultValue={s.platformName} maxLength={60} />
            </label>
            <label>
              Chave Pix da conta recebedora
              <input name="pix_key" defaultValue={s.pixKey} maxLength={77} placeholder="Chave Pix (placeholder até o adquirente)" />
              <span className="small muted">Usada no BR Code de todas as cobranças.</span>
            </label>
            <label>
              Validade da cobrança Pix (minutos)
              <input name="payment_ttl_minutes" required type="number" min={5} max={1440} defaultValue={s.paymentTtlMinutes} />
            </label>
            <div className="form-row">
              <label>
                Taxa padrão (%)
                <input name="default_fee_percent" required defaultValue={(feeBps / 100).toFixed(2).replace('.', ',')} inputMode="decimal" />
              </label>
              <label>
                Taxa fixa padrão (R$)
                <input name="default_fixed_fee" required defaultValue={(s.defaultFixedFeeCents / 100).toFixed(2).replace('.', ',')} inputMode="decimal" />
              </label>
            </div>
            <button className="btn-primary" type="submit">Salvar configurações</button>
          </form>
        </div>

        <div className="card">
          <h2>Ambiente</h2>
          <table>
            <tbody>
              <tr><th>Simulação de Pix</th><td className="right">{simulationEnabled() ? 'Ativa' : 'Desativada'}</td></tr>
              <tr><th>Banco</th><td className="right">{process.env.CLOUDFLARE_D1_DATABASE_ID ? 'Cloudflare D1' : 'SQLite (local)'}</td></tr>
              <tr><th>Cron de manutenção</th><td className="right">{process.env.CRON_SECRET ? 'Protegido' : 'Sem CRON_SECRET'}</td></tr>
              <tr><th>Envio de e-mails</th><td className="right">{email.configured ? `${email.provider === 'smtp' ? 'SMTP' : 'Resend'} · ${email.from}` : 'Falta configurar'}</td></tr>
              <tr><th>Webhooks locais</th><td className="right">{process.env.ALLOW_LOCAL_WEBHOOKS === 'true' ? 'Permitidos (dev)' : 'Bloqueados'}</td></tr>
            </tbody>
          </table>
          {email.configured ? null : (
            <p className="small" style={{ marginTop: 14 }}>
              Para enviar os acessos aos compradores, defina na Vercel <code>SMTP_USER</code> (o Gmail da Athenys) e <code>SMTP_PASS</code> (a senha de app dessa conta) e publique de novo.
              Com domínio próprio, use <code>RESEND_API_KEY</code> e <code>EMAIL_FROM</code>.
            </p>
          )}
        </div>
      </div>

      <div className="card section" style={{ maxWidth: 560 }}>
        <h2>Adquirentes do Pix</h2>
        <p className="small">Cada vendedor escolhe a adquirente no painel dele e vê só o número. Quem não escolhe usa a padrão, e é para ela que todos voltam se você desligar uma.</p>
        {routes.length ? (
          <table>
            <tbody>
              {routes.map((r) => (
                <tr key={r.id}>
                  <th>{r.label}<br /><span className="small muted">{r.institution} · {r.isDefault ? 'padrão' : `${r.merchants} ${r.merchants === 1 ? 'conta escolheu' : 'contas escolheram'}`}</span></th>
                  <td className="right">
                    {r.isDefault ? <span className="badge badge-success">Ligada</span> : (
                      <form action={setPixRouteAction} className="pd-switch-form">
                        <input type="hidden" name="route" value={r.id} />
                        <input type="hidden" name="on" value={r.on ? '0' : '1'} />
                        <button type="submit" className={`pd-switch${r.on ? ' on' : ''}`} role="switch" aria-checked={r.on} aria-label={r.label}><i />{r.on ? 'Ligada' : 'Desligada'}</button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="small">Nenhum parceiro de Pix configurado.</p>}
      </div>

      <div className="card section" style={{ maxWidth: 560 }}>
        <h2>Proteção dos dados</h2>
        <p className="small">CPF, documentos, chaves Pix, endereços e tokens são criptografados pela Athenys antes de ir para o banco. Quem copiar o banco não consegue ler esses dados.</p>
        <table>
          <tbody>
            <tr><th>Criptografia</th><td className="right">{protectedOn ? <span className="badge badge-success">Ligada</span> : <span className="badge badge-warn">Falta a chave</span>}</td></tr>
            <tr><th>Dados antigos sem proteção</th><td className="right">{unprotected}</td></tr>
          </tbody>
        </table>
        {!protectedOn ? (
          <p className="small" style={{ marginTop: 14 }}>
            Crie a variável <code>DATA_ENCRYPTION_KEY</code> na Vercel com ao menos 40 caracteres aleatórios e publique de novo. Guarde uma cópia dela em lugar seguro: sem a chave, os dados não abrem mais.
          </p>
        ) : unprotected ? (
          <form action={protectDataAction} style={{ marginTop: 14 }}>
            <button className="btn-primary" type="submit">Criptografar dados antigos</button>
          </form>
        ) : null}
      </div>
    </>
  );
}
