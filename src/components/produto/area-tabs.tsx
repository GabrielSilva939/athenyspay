'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Seg } from '@/components/seg';

const TABS = [['', 'Aulas'], ['/alunos', 'Alunos'], ['/aparencia', 'Aparência']] as const;

/** Topo da área de membros no painel: abas e prévia como aluno. */
export function AreaTabs({ base }: { base: string }) {
  const path = usePathname();
  const productId = base.split('/').at(-2);
  const current = path.startsWith(`${base}/alunos`) ? '/alunos' : path.startsWith(`${base}/aparencia`) ? '/aparencia' : '';
  return (
    <div className="ma-top">
      <h2 className="pd-h">Área de membros</h2>
      <div className="row">
        <Seg as="nav" className="ed-chips" aria-label="Seções da área de membros">
          {TABS.map(([href, label]) => <Link key={label} href={`${base}${href}`} className={href === current ? 'on' : ''} aria-current={href === current ? 'page' : undefined}>{label}</Link>)}
        </Seg>
        <a className="btn" href={`/aluno/curso/${productId}`} target="_blank" rel="noreferrer">Ver como aluno</a>
      </div>
    </div>
  );
}
