import Link from 'next/link';
import { SaleAlerts } from '@/components/sale-alerts';
import { DashboardEntrance } from '@/components/athenys-auth';
import { requireMerchant } from '@/lib/auth';
import { switchMerchantAction } from './lojas/actions';
import { logoutAction } from '../actions/auth';
import { AppShell } from '@/components/app-shell';
import { ThemeToggle } from '@/components/client-ui';
import { MerchantBadge, SELLER_STATUS_LABELS } from '@/components/ui';
import { AccountCard } from '@/components/account-card';
import { SideNav, type NavGroup } from '@/components/side-nav';
import { DemoPopup } from '@/components/demo-popup';
import { isDemoEmail } from '@/lib/demo';
import { maskDocument } from '@/lib/util';
import { autoSubmitIfComplete } from '@/lib/domain/profile';

export const dynamic = 'force-dynamic';

const GROUPS: NavGroup[] = [
  {
    items: [
      { href: '/dashboard', label: 'Visão geral', icon: 'home' },
      { href: '/dashboard/cobrancas', label: 'Cobranças', icon: 'receipt' },
      { href: '/dashboard/produtos', label: 'Produtos', icon: 'box' },
      { href: '/dashboard/links', label: 'Links de pagamento', icon: 'link' },
      { href: '/dashboard/clientes', label: 'Clientes', icon: 'users' },
      { href: '/dashboard/cupons', label: 'Cupons', icon: 'tag' },
      { href: '/dashboard/financeiro', label: 'Financeiro', icon: 'wallet' },
      { href: '/dashboard/taxas', label: 'Taxas e prazos', icon: 'receipt' },
      { href: '/dashboard/adquirentes', label: 'Adquirentes', icon: 'route' },
      { href: '/dashboard/recuperacao', label: 'Recuperação', icon: 'chart' },
      { href: '/dashboard/rastreamento', label: 'AthenysTracker', icon: 'target' },
    ],
  },
  {
    title: 'Integrações',
    items: [
      { href: '/dashboard/integracoes', label: 'Apps', icon: 'plug' },
      { href: '/dashboard/webhooks', label: 'Webhooks', icon: 'webhook' },
      { href: '/dashboard/api-keys', label: 'Athenys API', icon: 'key' },
      { href: '/dashboard/checkout-api', label: 'Lojas conectadas', icon: 'box' },
      { href: '/dashboard/docs', label: 'Documentação da API', icon: 'book' },
    ],
  },
  {
    title: 'Conta',
    items: [
      { href: '/dashboard/notificacoes', label: 'Notificações', icon: 'list' },
      { href: '/dashboard/cadastro', label: 'Minha conta', icon: 'id' },
      { href: '/dashboard/configuracoes', label: 'Marca e checkout', icon: 'palette' },
      { href: '/dashboard/suporte', label: 'Suporte', icon: 'chat' },
    ],
  },
];

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { user, merchant: loaded, merchants } = await requireMerchant();
  // Cadastro incompleto que já está completo passa para análise ao abrir qualquer página do painel.
  const sentNow = await autoSubmitIfComplete(loaded.id, ['incomplete']).catch(() => false);
  const merchant = sentNow ? { ...loaded, status: 'under_review' as const } : loaded;

  // O documento do cadastro já diz o tipo, sem outra ida ao banco.
  const docSize = (merchant.document ?? '').replace(/\D/g, '').length;
  const kind = docSize === 14 ? 'Empresa' : docSize === 11 ? 'Pessoa física' : 'Tipo a definir';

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
          <form action={logoutAction} style={{ marginTop: 8 }}>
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
            {merchant.status === 'incomplete' || merchant.status === 'rejected' ? (
              <Link href="/dashboard/cadastro" className="small topbar-link">
                {merchant.status === 'rejected' ? 'Corrigir cadastro' : 'Continuar cadastro'}
              </Link>
            ) : null}
          </div>
          <div className="topbar-end">
            <ThemeToggle />
            <AccountCard
              store={merchant.brand_name}
              email={user.email}
              kind={kind}
              document={docSize === 14 || docSize === 11 ? maskDocument(merchant.document) : null}
              status={SELLER_STATUS_LABELS[merchant.status]}
              active={merchant.status === 'approved'}
            />
          </div>
        </header>
        <main className="content">
          <DashboardEntrance />
          {children}
          {isDemoEmail(user.email) ? <DemoPopup /> : null}
          <SaleAlerts />
        </main>
    </AppShell>
  );
}
