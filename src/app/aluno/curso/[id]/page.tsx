import Link from 'next/link';
import { courseView, roman, shortDate } from '@/components/aluno/course';
import { ProgressBar, StudentShell } from '@/components/aluno/shell';
import { getContent } from '@/lib/domain/area';
import { getProductSettings } from '@/lib/domain/product-shell';
import { getProgress } from '@/lib/domain/students';
import { requireCourse } from '@/lib/student-auth';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { product, area } = await requireCourse((await params).id);
  return { title: area.title || product.name };
}

export default async function CoursePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { product, area, student, enrollment } = await requireCourse(id);
  const [modules, progress, settings] = await Promise.all([
    getContent(id, true),
    enrollment ? getProgress(enrollment.student_id, id) : new Map(),
    getProductSettings(id, product.kind),
  ]);
  const course = courseView(modules, progress, enrollment);
  const base = `/aluno/curso/${id}`;
  const complete = course.lessons.length > 0 && course.done === course.lessons.length;

  return (
    <StudentShell brand={product.brand_name} home="/aluno" student={student} accent={area.accent_color} preview={enrollment ? undefined : `/dashboard/produtos/${id}/membros`}>
      <section className={`al-hero${area.banner_url ? ' has-banner' : ''}`}>
        {area.banner_url ? <img src={area.banner_url} alt="" /> : null}
        <div className="al-wrap">
          <h1>{area.title || product.name}</h1>
          {area.description || product.description ? <p>{area.description || product.description}</p> : null}
          {course.next ? (
            <div className="al-hero-go">
              <Link className="al-btn" href={`${base}/aula/${course.next.id}`}>{complete ? 'Rever as aulas' : course.started ? 'Continuar' : 'Começar agora'}</Link>
              {complete ? <span>Você concluiu todas as aulas.</span> : <span>{course.next.title}</span>}
            </div>
          ) : null}
          {course.lessons.length ? <ProgressBar percent={course.percent} label={`${course.done} de ${course.lessons.length} aulas`} /> : null}
        </div>
      </section>

      <main className="al-wrap">
        {course.modules.length === 0 ? (
          <div className="al-empty"><strong>As aulas ainda não foram publicadas</strong><p>Seu acesso já está garantido. Assim que o conteúdo entrar no ar, ele aparece aqui.</p></div>
        ) : null}
        {course.modules.map((m, i) => (
          <section key={m.id} className="al-module" aria-labelledby={`m-${m.id}`}>
            <div className="al-cover">{m.cover_url ? <img src={m.cover_url} alt="" /> : <span aria-hidden="true">{roman(i + 1)}</span>}</div>
            <div>
              <header>
                <h2 id={`m-${m.id}`}>{m.title}</h2>
                <small>{m.lessons.filter((l) => l.done).length} de {m.lessons.length}</small>
              </header>
              <ol className="al-lessons">
                {m.lessons.map((l) => {
                  const inner = (
                    <>
                      <i className={`al-mark${l.done ? ' done' : ''}`} aria-hidden="true">{l.done ? '✓' : ''}</i>
                      <span>{l.title}</span>
                      <small>{l.opensAt ? `Abre em ${shortDate(l.opensAt)}` : l.done ? 'Concluída' : l.id === course.next?.id && course.started ? 'Continuar' : ''}</small>
                    </>
                  );
                  return <li key={l.id}>{l.opensAt ? <div className="al-lesson locked">{inner}</div> : <Link className="al-lesson" href={`${base}/aula/${l.id}`}>{inner}</Link>}</li>;
                })}
              </ol>
            </div>
          </section>
        ))}
        {settings.support_email || settings.support_whatsapp ? (
          <footer className="al-foot">
            Precisa de ajuda?{' '}
            {settings.support_email ? <a href={`mailto:${settings.support_email}`}>{settings.support_email}</a> : null}
            {settings.support_whatsapp ? <a href={`https://wa.me/${settings.support_whatsapp}`} target="_blank" rel="noopener noreferrer">WhatsApp</a> : null}
          </footer>
        ) : null}
      </main>
    </StudentShell>
  );
}
