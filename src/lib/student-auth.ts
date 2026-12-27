import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { SESSION_COOKIE, getActiveAccess, getCurrentUser } from './auth';
import { db } from './db';
import { getArea, type MemberArea } from './domain/area';
import { activeEnrollment, closeStudentSession, openStudentSession, readStudentSession, type Enrollment, type StudentSession } from './domain/students';
import type { ProductRow } from './domain/products';

/** Sessão do aluno: cookie próprio, sem relação com o login do lojista. */
export const STUDENT_COOKIE = 'cp_aluno';

export const getStudent = cache(async (): Promise<StudentSession | null> => readStudentSession((await cookies()).get(STUDENT_COOKIE)?.value));

export async function startStudentSession(studentId: string, scope: string | null): Promise<void> {
  const jar = await cookies();
  await closeStudentSession(jar.get(STUDENT_COOKIE)?.value);
  const { token, expires } = await openStudentSession(studentId, scope);
  jar.set(STUDENT_COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', expires });
}

export async function endStudentSession(): Promise<void> {
  const jar = await cookies();
  await closeStudentSession(jar.get(STUDENT_COOKIE)?.value);
  jar.delete(STUDENT_COOKIE);
}

export type CourseAccess = {
  product: ProductRow & { brand_name: string };
  area: MemberArea;
  student: StudentSession | null;
  /** Nulo na prévia: a equipe da loja vê a área sem ser aluna, e nada é gravado. */
  enrollment: Enrollment | null;
};

/** Quem pode abrir a área deste produto: aluno com acesso liberado ou alguém da loja, em modo prévia. */
export const courseAccess = cache(async (productId: string): Promise<CourseAccess | null> => {
  const [student, product, area] = await Promise.all([
    getStudent(),
    db().first<ProductRow & { brand_name: string }>('SELECT p.*, m.brand_name FROM products p JOIN merchants m ON m.id = p.merchant_id WHERE p.id = ?', [productId]),
    getArea(productId),
  ]);
  if (!product || !area) return null;
  const enrollment = student ? await activeEnrollment(student, productId) : undefined;
  if (enrollment) return { product, area, student, enrollment };
  if (!(await cookies()).get(SESSION_COOKIE)) return null;
  const user = await getCurrentUser();
  const access = user ? await getActiveAccess(user.id) : null;
  return access?.merchantId === product.merchant_id ? { product, area, student: null, enrollment: null } : null;
});

export async function requireCourse(productId: string): Promise<CourseAccess> {
  const access = await courseAccess(productId);
  if (access) return access;
  if (await getStudent()) notFound();
  redirect('/aluno/entrar');
}
