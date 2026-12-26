'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { runAfterResponse } from '@/lib/background';
import { db } from '@/lib/db';
import { emailProviderStatus } from '@/lib/email';
import { getLesson } from '@/lib/domain/area';
import { getProductByLink } from '@/lib/domain/products';
import { enrollmentForPayment, loginWithCode, loginWithToken, releaseDate, requestLogin, setDone } from '@/lib/domain/students';
import { endStudentSession, getStudent, requireCourse, startStudentSession } from '@/lib/student-auth';
import type { PaymentRow } from '@/lib/types';
import { errorMessage, isValidEmail } from '@/lib/util';

const str = (fd: FormData, key: string) => String(fd.get(key) ?? '').trim();
const enter = (params: Record<string, string>): never => redirect(`/aluno/entrar?${new URLSearchParams(params)}`);

export async function requestLoginAction(fd: FormData) {
  const email = str(fd, 'email').toLowerCase().slice(0, 200);
  if (!isValidEmail(email)) enter({ erro: 'Informe um e-mail válido.' });
  if (!emailProviderStatus().configured) {
    enter({ erro: 'O envio de códigos ainda não está disponível. Abra a página do seu pedido e use o botão de acesso.' });
  }
  // Depois da resposta: nem o texto nem o tempo revelam se este e-mail tem conta.
  await runAfterResponse(async () => {
    const r = await requestLogin(email);
    if (!r.sent && r.reason !== 'no_account') console.error('[aluno] código não enviado:', r.reason);
  });
  enter({ email });
}

export async function codeLoginAction(fd: FormData) {
  const email = str(fd, 'email').toLowerCase();
  try {
    const { studentId } = await loginWithCode(email, str(fd, 'code'));
    await startStudentSession(studentId, null);
  } catch (err) {
    enter({ email, erro: errorMessage(err) });
  }
  redirect('/aluno');
}

export async function tokenLoginAction(fd: FormData) {
  let to = '/aluno';
  try {
    const { studentId, productId } = await loginWithToken(str(fd, 'token'));
    await startStudentSession(studentId, null);
    if (productId) to = `/aluno/curso/${productId}`;
  } catch (err) {
    enter({ erro: errorMessage(err) });
  }
  redirect(to);
}

/**
 * Entrada pela tela do pedido pago. A sessão só abre o produto deste pedido: quem tem o endereço do pedido
 * (o vendedor, por exemplo) não chega às outras compras do aluno.
 */
export async function orderLoginAction(fd: FormData) {
  const id = str(fd, 'paymentId');
  const payment = await db().first<PaymentRow>('SELECT * FROM payments WHERE id = ?', [id]);
  const product = payment?.payment_link_id ? await getProductByLink(payment.payment_link_id) : undefined;
  const enrollment = payment && product ? await enrollmentForPayment(product, payment) : null;
  if (!enrollment) return enter({ erro: 'Este acesso não está liberado. Fale com o suporte do vendedor.' });
  const current = await getStudent();
  // Quem já entrou com o próprio e-mail continua vendo todas as suas compras.
  if (current?.id !== enrollment.student_id || (current.scope && current.scope !== enrollment.product_id)) {
    await startStudentSession(enrollment.student_id, enrollment.product_id);
  }
  redirect(`/aluno/curso/${enrollment.product_id}`);
}

export async function logoutAction() {
  await endStudentSession();
  redirect('/aluno/entrar');
}

export async function toggleDoneAction(fd: FormData) {
  const productId = str(fd, 'productId');
  const lessonId = str(fd, 'lessonId');
  const { enrollment } = await requireCourse(productId);
  const lesson = await getLesson(productId, lessonId);
  if (!enrollment || !lesson?.published || releaseDate(enrollment.created_at, lesson.release_days)) return;
  await setDone(enrollment.student_id, productId, lessonId, str(fd, 'done') === '1');
  revalidatePath(`/aluno/curso/${productId}`, 'layout');
}
