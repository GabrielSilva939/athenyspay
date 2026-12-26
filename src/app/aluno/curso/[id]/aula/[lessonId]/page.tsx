import Link from 'next/link';
import { notFound } from 'next/navigation';
import { toggleDoneAction } from '@/app/aluno/actions';
import { courseView, shortDate } from '@/components/aluno/course';
import { ProgressBar, StudentShell } from '@/components/aluno/shell';
import { SubmitButton } from '@/components/client-ui';
import { runAfterResponse } from '@/lib/background';
import { getContent, getLesson, listMaterials } from '@/lib/domain/area';
import { getProgress, markSeen, releaseDate } from '@/lib/domain/students';
import { lessonVideo } from '@/lib/lesson-video';
import { requireCourse } from '@/lib/student-auth';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string; lessonId: string }> };

export async function generateMetadata({ params }: Params) {
  const { id, lessonId } = await params;
  await requireCourse(id);
  return { title: (await getLesson(id, lessonId))?.title ?? 'Aula' };
}

/** Texto da aula: parágrafos e endereços clicáveis, sem aceitar HTML do produtor. */
function LessonText({ text }: { text: string }) {
  return (
    <div className="al-text-body">
      {text.split(/\n{2,}/).map((p, i) => (
        <p key={i}>{p.split(/(https?:\/\/[^\s]+)/).map((part, j) => (/^https?:\/\//.test(part) ? <a key={j} href={part} target="_blank" rel="noopener noreferrer">{part}</a> : part))}</p>
      ))}
    </div>
  );
}

const fileSize = (bytes: number) => (bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

export default async function LessonPage({ params }: Params) {
  const { id, lessonId } = await params;
  const { product, area, student, enrollment } = await requireCourse(id);
  const [lesson, modules, materials, progress] = await Promise.all([
    getLesson(id, lessonId),
    // Na prévia o produtor abre também as aulas em rascunho.
    getContent(id, Boolean(enrollment)),
    listMaterials(lessonId),
    enrollment ? getProgress(enrollment.student_id, id) : new Map(),
  ]);
  if (!lesson || (enrollment && !lesson.published)) notFound();
  const course = courseView(modules, progress, enrollment);
  const base = `/aluno/curso/${id}`;
  const opensAt = enrollment ? releaseDate(enrollment.created_at, lesson.release_days) : null;
  const at = course.lessons.findIndex((l) => l.id === lessonId);
  const prev = course.lessons[at - 1];
  const next = course.lessons[at + 1];
  const done = progress.get(lessonId)?.done ?? false;
  const video = opensAt ? null : lessonVideo(lesson.video_url);
  if (enrollment && !opensAt) await runAfterResponse(() => markSeen(enrollment.student_id, id, lessonId));

  return (
    <StudentShell brand={product.brand_name} home={base} student={student} accent={area.accent_color} preview={enrollment ? undefined : `/dashboard/produtos/${id}/membros/aula/${lessonId}`}>
      <div className="al-wrap al-watch">
        <main>
          <Link className="al-back" href={base}>← {area.title || product.name}</Link>
          {opensAt ? (
            <div className="al-empty"><strong>Esta aula abre em {shortDate(opensAt)}</strong><p>O conteúdo deste curso é liberado aos poucos.</p></div>
          ) : (
            <>
              {video ? (
                <div className="al-video">
                  {video.type === 'iframe' ? (
                    <iframe src={video.src} title={lesson.title} allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowFullScreen />
                  ) : (
                    <video src={video.src} controls playsInline preload="metadata" controlsList="nodownload" />
                  )}
                </div>
              ) : null}
              <h1 className="al-h1">{lesson.title}</h1>
              <div className="al-actions">
                {enrollment ? (
                  <form action={toggleDoneAction}>
                    <input type="hidden" name="productId" value={id} />
                    <input type="hidden" name="lessonId" value={lessonId} />
                    <input type="hidden" name="done" value={done ? '0' : '1'} />
                    <SubmitButton className={done ? 'al-btn ghost' : 'al-btn'} pendingLabel="Salvando…">{done ? '✓ Aula concluída' : 'Marcar como concluída'}</SubmitButton>
                  </form>
                ) : null}
                <nav aria-label="Navegar entre as aulas">
                  {prev && !prev.opensAt ? <Link className="al-btn ghost" href={`${base}/aula/${prev.id}`}>Anterior</Link> : null}
                  {next && !next.opensAt ? <Link className="al-btn ghost" href={`${base}/aula/${next.id}`}>Próxima</Link> : null}
                </nav>
              </div>
              {lesson.body ? <LessonText text={lesson.body} /> : null}
              {materials.length ? (
                <section className="al-materials">
                  <h2>Materiais da aula</h2>
                  <ul>
                    {materials.map((m) => (
                      <li key={m.id}>
                        <a href={m.url ?? `/api/aluno/material/${m.id}`} {...(m.url ? { target: '_blank', rel: 'noopener noreferrer' } : { download: true })}>
                          <span>{m.title}</span><small>{m.url ? 'Abrir link' : `Baixar · ${fileSize(m.size_bytes)}`}</small>
                        </a>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
              {!video && !lesson.body && !materials.length ? <p className="al-muted">Esta aula ainda não tem conteúdo.</p> : null}
            </>
          )}
        </main>
        <aside aria-label="Conteúdo do curso">
          <h2>Conteúdo do curso</h2>
          <ProgressBar percent={course.percent} label={`${course.done} de ${course.lessons.length} aulas`} />
          {course.modules.map((m) => (
            <details key={m.id} open={m.lessons.some((l) => l.id === lessonId)}>
              <summary>{m.title}</summary>
              <ol className="al-lessons">
                {m.lessons.map((l) => {
                  const inner = <><i className={`al-mark${l.done ? ' done' : ''}`} aria-hidden="true">{l.done ? '✓' : ''}</i><span>{l.title}</span>{l.opensAt ? <small>{shortDate(l.opensAt)}</small> : null}</>;
                  return <li key={l.id}>{l.opensAt ? <div className="al-lesson locked">{inner}</div> : <Link className={`al-lesson${l.id === lessonId ? ' on' : ''}`} aria-current={l.id === lessonId ? 'page' : undefined} href={`${base}/aula/${l.id}`}>{inner}</Link>}</li>;
                })}
              </ol>
            </details>
          ))}
        </aside>
      </div>
    </StudentShell>
  );
}
