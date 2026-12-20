import Link from 'next/link';
import { DashboardEntrance } from '@/components/athenys-auth';
import { requireMerchant } from '@/lib/auth';
import { switchMerchantAction } from './lojas/actions';
import { logoutAction } from '../actions/auth';
import { AppShell } from '@/components/app-shell';
import { ThemeToggle } from '@/components/client-ui';
import { MerchantBadge } from '@/components/ui';
import { SideNav, type NavGroup } from '@/components/side-nav';
import { DemoPopup } from '@/components/demo-popup';
import { isDemoEmail } from '@/lib/demo';
import { autoSubmitIfComplete, cadastroProgress, getProfile, type ProfileRow } from '@/lib/domain/profile';
import { getKycItems } from '@/lib/domain/kyc';
import { AccountTrack } from '@/components/account-track';

export const dynamic = 'force-dynamic';

const GROUPS: NavGroup[] = [
  {
    items: [
      { href: '/dashboard', label: 'Visão geral', icon: 'home' },
      { href: '/dashboard/cobrancas', label: 'Cobranças', icon: 'receipt' },
      { href: '/dashboard/links', label: 'Links de pagamento', icon: 'link' },
      { href: '/dashboard/clientes', label: 'Clientes', icon: 'users' },
      { href: '/dashboard/cupons', label: 'Cupons', icon: 'tag' },
      { href: '/dashboard/financeiro', label: 'Financeiro', icon: 'wallet' },
      { href: '/dashboard/taxas', label: 'Taxas e prazos', icon: 'receipt' },
      { href: '/dashboard/recuperacao', label: 'Recuperação', icon: 'chart' },
    ],
  },
  {
    title: 'Desenvolvedores',
    items: [
      { href: '/dashboard/api-keys', label: 'Chaves de API', icon: 'key' },
      { href: '/dashboard/webhooks', label: 'Webhooks', icon: 'webhook' },
      { href: '/dashboard/docs', label: 'Documentação da API', icon: 'book' },
    ],
  },
  {
    title: 'Conta',
    items: [
      { href: '/dashboard/notificacoes', label: 'Notificações', icon: 'list' },
      { href: '/dashboard/cadastro', label: 'Minha conta', icon: 'id' },
      { href: '/dashboard/configuracoes', label: 'Marca e checkout', icon: 'palette' },
    ],
  },
];

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { user, merchant: loaded, merchants } = await requireMerchant();
  // Cadastro incompleto que já está completo passa para análise ao abrir qualquer página do painel.
  const sentNow = await autoSubmitIfComplete(loaded.id, ['incomplete']).catch(() => false);
  const merchant = sentNow ? { ...loaded, status: 'under_review' as const } : loaded;

  const notice =
    merchant.status === 'approved' ? null : (
      <AccountTrack
        status={merchant.status}
        reason={merchant.status_reason}
        steps={cadastroProgress(merchant, (await getProfile(merchant.id)) as ProfileRow | null, await getKycItems(merchant))}
      />
    );

  return (
    <AppShell
      sidebar={
      <aside className="sidebar">
        <Link href="/dashboard" className="logo">
          <i className="mark" /> ATHENYS <span>PAY</span>
        </Link>
        <SideNav groups={GROUPS} />
        <div className="sidefoot">
          {merchants.length > 1 ? (
            <form action={switchMerchantAction} style={{ marginBottom: 8 }}>
              <select name="merchant_id" defaultValue={merchant.id} aria-label="Loja ativa" style={{ width: '100%' }}>
                {merchants.map((m) => (
                  <option key={m.merchant.id} value={m.merchant.id}>{m.merchant.brand_name}</option>
                ))}
              </select>
              <button type="submit" className="btn-sm" style={{ marginTop: 6 }}>Trocar loja</button>
            </form>
          ) : (
            <b>{merchant.brand_name}</b>
          )}
          <div className="small muted" style={{ marginBottom: 8, wordBreak: 'break-all' }}>
            {user.email}
          </div>
          <form action={logoutAction}>
            <button type="submit" className="btn-sm">
              Sair
            </button>
          </form>
        </div>
      </aside>
      }
    >
        <header className="topbar">
          <div className="row">
            <span className="muted small">Status:</span>
            <MerchantBadge status={merchant.status} seller />
          </div>
          <ThemeToggle />
        </header>
        <main className="content">
          <DashboardEntrance />
          {notice}
          {children}
          {isDemoEmail(user.email) ? <DemoPopup /> : null}
        </main>
    </AppShell>
  );
}
