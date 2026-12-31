import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';
import { submitCompleteSoon } from '@/lib/domain/profile';
import { getQueues, latestNotices } from '@/lib/domain/admin-metrics';
import { listVisits } from '@/lib/domain/hub-visits';
import { HUB } from '@/lib/domain/hub';
import { logoutAdminAction } from '@/app/actions/auth';
import { AppShell } from '@/components/app-shell';
import { ThemeToggle } from '@/components/client-ui';
import { HubToasts, LiveRefresh } from '@/components/hub-ui';
import { HubInside } from '@/components/hub-return';
import { HubWatch } from '@/components/hub-visits';
import { SideNav, type NavGroup } from '@/components/side-nav';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Painel', robots: { index: false, follow: false } };

const groups = (q: { review: number; withdrawals: number; tickets: number }): NavGroup[] => [
  {
    items: [
      { href: HUB, label: 'Visão geral', icon: 'home', exact: true, ready: 'hover' },
      { href: `${HUB}/vendas`, label: 'Vendas', icon: 'receipt', ready: 'hover' },
      { href: `${HUB}/sellers`, label: 'Sellers', icon: 'users', count: q.review, ready: 'hover' },
      { href: `${HUB}/rotas`, label: 'Rotas', icon: 'route', ready: 'hover' },
      { href: `${HUB}/taxas`, label: 'Taxas', icon: 'tag', ready: 'hover' },
      { href: `${HUB}/saques`, label: 'Saques', icon: 'bank', count: q.withdrawals, ready: 'hover' },
      { href: `${HUB}/suporte`, label: 'Suporte', icon: 'chat', count: q.tickets },
      { href: `${HUB}/relatorios`, label: 'Relatórios', icon: 'chart', ready: 'hover' },
    ],
  },
  {
    title: 'Sistema',
    items: [
      { href: `${HUB}/seguranca`, label: 'Segurança', icon: 'shield' },
      { href: `${HUB}/equipe`, label: 'Quem tem acesso', icon: 'key' },
      { href: `${HUB}/auditoria`, label: 'Histórico', icon: 'list', ready: 'hover' },
      { href: `${HUB}/configuracoes`, label: 'Configurações', icon: 'settings', ready: 'hover' },
      { href: `${HUB}/conta`, label: 'Minha conta', icon: 'id' },
    ],
  },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAdmin();
  // Cadastros completos que ainda estavam incompletos vão para "Cadastros para aprovar".
  await submitCompleteSoon();
  const [queues, notices, visits] = await Promise.all([getQueues(), latestNotices(), listVisits(10)]);
  return (
    <AppShell
      sidebar={
      <aside className="sidebar">
        <Link href={HUB} className="logo">
          <i className="mark" /> ATHENYS <span>PAY</span>
        </Link>
        <SideNav groups={groups(queues)} />
        <div className="sidefoot">
          <b>{user.name}</b>
          <div className="small muted" style={{ marginBottom: 8, wordBreak: 'break-all' }}>
            {user.email}
          </div>
          <form action={logoutAdminAction}>
            <button type="submit" className="btn-sm">
              Sair
            </button>
          </form>
        </div>
      </aside>
      }
    >
      <header className="topbar">
        <span className="muted small">Painel da Athenys</span>
        <span className="row"><HubWatch initial={visits} /><LiveRefresh /><ThemeToggle /></span>
      </header>
      <main className="content">{children}</main>
      <HubToasts notices={notices} />
      <HubInside />
    </AppShell>
  );
}
