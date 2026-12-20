import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';
import { submitAllComplete } from '@/lib/domain/profile';
import { logoutAdminAction } from '../../actions/auth';
import { AppShell } from '@/components/app-shell';
import { ThemeToggle } from '@/components/client-ui';
import { SideNav, type NavGroup } from '@/components/side-nav';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false, follow: false } };

const GROUPS: NavGroup[] = [
  {
    title: 'Administração',
    items: [
      { href: '/admin', label: 'Visão geral', icon: 'chart' },
      { href: '/admin/merchants', label: 'Lojistas e análise', icon: 'users' },
      { href: '/admin/transacoes', label: 'Transações', icon: 'receipt' },
      { href: '/admin/saques', label: 'Saques', icon: 'bank' },
      { href: '/admin/relatorios', label: 'Relatórios', icon: 'chart' },
      { href: '/admin/auditoria', label: 'Auditoria', icon: 'list' },
      { href: '/admin/configuracoes', label: 'Configurações', icon: 'settings' },
    ],
  },
  {
    title: 'Conta',
    items: [
      { href: '/admin/conta', label: 'Minha conta', icon: 'id' },
      { href: '/admin/equipe', label: 'Administradores', icon: 'shield' },
    ],
  },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAdmin();
  // Cadastros completos que ainda estavam incompletos vão para "Cadastros para aprovar".
  await submitAllComplete().catch(() => 0);
  return (
    <AppShell
      sidebar={
      <aside className="sidebar">
        <Link href="/admin" className="logo">
          <i className="mark" /> ATHENYS <span>PAY</span>
        </Link>
        <SideNav groups={GROUPS} />
        <div className="sidefoot">
          <b>Equipe Athenys Pay</b>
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
        <span className="muted small">Área administrativa</span>
        <ThemeToggle />
      </header>
      <main className="content">{children}</main>
    </AppShell>
  );
}
