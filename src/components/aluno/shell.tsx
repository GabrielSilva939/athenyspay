import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import { logoutAction } from '@/app/aluno/actions';
import type { StudentSession } from '@/lib/domain/students';
import { accentStyle } from './course';

/** Topo comum da área: marca do curso, conta do aluno e, na prévia, a volta para o painel. */
export function StudentShell({ brand, home, student, accent = null, preview, children }: {
  brand: string;
  home: string;
  student: StudentSession | null;
  accent?: string | null;
  preview?: string;
  children: ReactNode;
}) {
  return (
    <div className="al" style={accentStyle(accent) as CSSProperties}>
      {preview ? (
        <div className="al-preview"><span>Prévia: é assim que o aluno vê. Seu progresso não é gravado.</span><Link href={preview}>Voltar ao editor</Link></div>
      ) : null}
      <header className="al-top">
        <Link href={home} className="al-brand">{brand}</Link>
        {student ? (
          <div className="al-account">
            <span title={student.email}>{student.name.split(' ')[0]}</span>
            <form action={logoutAction}><button type="submit" className="al-text">Sair</button></form>
          </div>
        ) : null}
      </header>
      {children}
    </div>
  );
}

export function ProgressBar({ percent, label }: { percent: number; label: string }) {
  return (
    <div className="al-progress">
      <div role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={label}><i style={{ width: `${percent}%` }} /></div>
      <span>{label}</span>
    </div>
  );
}
