import type { Metadata } from 'next';
import './aluno.css';

export const metadata: Metadata = { title: { default: 'Área de membros', template: '%s' }, robots: { index: false, follow: false } };

export default function StudentLayout({ children }: { children: React.ReactNode }) {
  return children;
}
