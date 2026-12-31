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
import { PanelTouch } from '@/components/panel-touch';
import { SideNav, type NavGroup } from '@/components/side-nav';
import { DemoPopup } from '@/components/demo-popup';
import { isDemoEmail } from '@/lib/demo';
import { runAfterResponse } from '@/lib/background';
import { maskDocument } from '@/lib/util';
import { autoSubmitIfComplete } from '@/lib/domain/profile';

export const dynamic = 'force-dynamic';

const GROUPS: NavGroup[] = [
  {
    items: [
      { href: '/dashboard', label: 'Visão geral', icon: 'home', ready: 'soon' },
      { href: '/dashboard/cobrancas', label: 'Cobranças', icon: 'receipt', ready: 'soon' },
      { href: '/dashboard/produtos', label: 'Produtos', icon: 'box', ready: 'soon' },
      { href: '/dashboard/links', label: 'Links de pagamento', icon: 'link', ready: 'soon' },
      { href: '/dashboard/clientes', label: 'Clientes', icon: 'users', ready: 'soon' },
      { href: '/dashboard/cupons', label: 'Cupons', icon: 'tag', ready: 'soon' },
      { href: '/dashboard/financeiro', label: 'Financeiro', icon: 'wallet', ready: 'soon' },
      { href: '/dashboard/taxas', label: 'Taxas e prazos', icon: 'receipt', ready: 'soon' },
      { href: '/dashboard/adquirentes', label: 'Adquirentes', icon: 'route', ready: 'soon' },
      { href: '/dashboard/recuperacao', label: 'Recuperação', icon: 'chart', ready: 'soon' },
      { href: '/dashboard/rastreamento', label: 'AthenysTracker', icon: 'target', ready: 'soon' },
    ],
  },
  {
    title: 'Integrações',
    items: [
      { href: '/dashboard/integracoes', label: 'Apps', icon: 'plug', ready: 'soon' },
      { href: '/dashboard/webhooks', label: 'Webhooks', icon: 'webhook', ready: 'soon' },
      { href: '/dashboard/api-keys', label: 'Athenys API', icon: 'key', ready: 'soon' },
      { href: '/dashboard/checkout-api', label: 'Lojas conectadas', icon: 'box', ready: 'soon' },
      { href: '/dashboard/docs', label: 'Documentação da API', icon: 'book', ready: 'soon' },
    ],
  },
  {
    title: 'Conta',
    items: [
      { href: '/dashboard/notificacoes', label: 'Notificações', icon: 'list', ready: 'soon' },
      { href: '/dashboard/cadastro', label: 'Minha conta', icon: 'id', ready: 'soon' },
      { href: '/dashboard/configuracoes', label: 'Marca e checkout', icon: 'palette', ready: 'soon' },
      { href: '/dashboard/suporte', label: 'Suporte', icon: 'chat', ready: 'soon' },
    ],
  },
];

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { user, merchant, merchants } = await requireMerchant();
  // Cadastro incompleto que já está completo passa para análise ao abrir qualquer página do painel, sem segurar a tela.
  if (merchant.status === 'incomplete') await runAfterResponse(() => autoSubmitIfComplete(merchant.id, ['incomplete']));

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
          <PanelTouch />
        </main>
    </AppShell>
  );
}
