'use client';

import { usePathname } from 'next/navigation';

const TITLES: Record<string, string> = {
  '/dashboard': 'Visão geral',
  '/dashboard/cobrancas': 'Cobranças',
  '/dashboard/produtos': 'Produtos',
  '/dashboard/links': 'Links de pagamento',
  '/dashboard/clientes': 'Clientes',
  '/dashboard/cupons': 'Cupons',
  '/dashboard/financeiro': 'Financeiro',
  '/dashboard/taxas': 'Taxas e prazos',
  '/dashboard/adquirentes': 'Adquirentes',
  '/dashboard/recuperacao': 'Recuperação de Pix',
  '/dashboard/rastreamento': 'AthenysTracker',
  '/dashboard/webhooks': 'Webhooks',
  '/dashboard/notificacoes': 'Notificações',
  '/dashboard/configuracoes': 'Marca e checkout',
  '/dashboard/suporte': 'Suporte',
  '/login/hub/vendas': 'Vendas',
  '/login/hub/sellers': 'Sellers',
  '/login/hub/taxas': 'Taxas',
  '/login/hub/saques': 'Saques',
  '/login/hub/suporte': 'Suporte',
  '/login/hub/relatorios': 'Relatórios',
  '/login/hub/seguranca': 'Segurança',
  '/login/hub/equipe': 'Quem tem acesso',
  '/login/hub/configuracoes': 'Configurações',
};

/** Aparece no instante do clique, com o nome da página, enquanto os dados chegam. */
export function PageLoading({ inner = false }: { inner?: boolean }) {
  const pathname = usePathname();
  const title = TITLES[pathname];
  const home = pathname === '/dashboard' || pathname === '/login/hub';
  return (
    <div className="sk" role="status" aria-label="Carregando">
      {inner ? null : (
        <div className="page-head">
          <div>
            {title ? <h1>{title}</h1> : <i className="sk-bar sk-h1" />}
            <i className="sk-bar sk-p" />
          </div>
        </div>
      )}
      {home ? <div className="sk-nums">{[0, 1, 2, 3].map((i) => <div key={i}><i className="sk-bar" /><i className="sk-bar sk-num" /></div>)}</div> : null}
      <div className="sk-rows">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i}><i className="sk-bar" /><i className="sk-bar" /></div>)}</div>
    </div>
  );
}
