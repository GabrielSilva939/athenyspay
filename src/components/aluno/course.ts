import type { AreaModule, LessonItem } from '@/lib/domain/area';
import { releaseDate, type Enrollment, type Progress } from '@/lib/domain/students';

export type LessonView = LessonItem & { done: boolean; seenAt: string | null; opensAt: Date | null; module: string };

export type CourseView = {
  modules: (Omit<AreaModule, 'lessons'> & { lessons: LessonView[] })[];
  lessons: LessonView[];
  done: number;
  percent: number;
  /** Aula para continuar: a última aberta que falta concluir ou a primeira que falta. */
  next: LessonView | null;
  started: boolean;
};

/** Junta aulas e progresso do aluno. Sem matrícula (prévia), tudo aparece aberto e sem progresso. */
export function courseView(modules: AreaModule[], progress: Progress, enrollment: Enrollment | null): CourseView {
  const view = modules.map((m) => ({
    ...m,
    lessons: m.lessons.map((l) => {
      const p = progress.get(l.id);
      return { ...l, module: m.title, done: p?.done ?? false, seenAt: p?.seen_at ?? null, opensAt: enrollment ? releaseDate(enrollment.created_at, l.release_days) : null };
    }),
  }));
  const lessons = view.flatMap((m) => m.lessons);
  const done = lessons.filter((l) => l.done).length;
  const open = lessons.filter((l) => !l.opensAt && !l.done);
  const recent = open.filter((l) => l.seenAt).sort((a, b) => (a.seenAt! < b.seenAt! ? 1 : -1))[0];
  return {
    modules: view,
    lessons,
    done,
    percent: lessons.length ? Math.round((done / lessons.length) * 100) : 0,
    next: recent ?? open[0] ?? lessons.find((l) => !l.opensAt) ?? null,
    started: progress.size > 0,
  };
}

export function roman(n: number): string {
  const steps: [number, string][] = [[50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let out = '';
  for (const [value, letters] of steps) for (; n >= value; n -= value) out += letters;
  return out;
}

export const shortDate = (d: Date) => d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' });

/** Cor de destaque do produtor, com o texto do botão claro ou escuro conforme a cor. */
export function accentStyle(accent: string | null): Record<string, string> {
  if (!accent) return {};
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16));
  return { '--al-accent': accent, '--al-on-accent': r * 0.299 + g * 0.587 + b * 0.114 > 140 ? '#0A0A0B' : '#FFFFFF' };
}
