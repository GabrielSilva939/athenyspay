import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ProgressBar, StudentShell } from '@/components/aluno/shell';
import { listCourses } from '@/lib/domain/students';
import { getStudent } from '@/lib/student-auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Meus acessos' };

export default async function StudentHome() {
  const student = await getStudent();
  if (!student) redirect('/aluno/entrar');
  const courses = await listCourses(student);
  if (courses.length === 1) redirect(`/aluno/curso/${courses[0].product_id}`);
  return (
    <StudentShell brand="ATHENYS" home="/aluno" student={student}>
      <main className="al-wrap">
        <h1 className="al-h1">Meus acessos</h1>
        {courses.length === 0 ? (
          <div className="al-empty">
            <strong>Nenhum acesso liberado para {student.email}</strong>
            <p>Se você comprou com outro e-mail, saia e entre com ele. Se o problema continuar, fale com o suporte do vendedor.</p>
          </div>
        ) : (
          <div className="al-courses">
            {courses.map((c) => {
              const percent = c.lessons ? Math.round((c.done / c.lessons) * 100) : 0;
              return (
                <Link key={c.product_id} href={`/aluno/curso/${c.product_id}`} className="al-course">
                  <div className="al-course-img">{c.image_url ? <img src={c.image_url} alt="" /> : <span>{c.name.slice(0, 1).toUpperCase()}</span>}</div>
                  <strong>{c.name}</strong>
                  <small>{c.brand_name}</small>
                  <ProgressBar percent={percent} label={`${percent}% concluído`} />
                </Link>
              );
            })}
          </div>
        )}
      </main>
    </StudentShell>
  );
}
