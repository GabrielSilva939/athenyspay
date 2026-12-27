import crypto from 'node:crypto';
import { db } from '../db';
import { sendEmail } from '../email';
import { renderEmail } from '../email-template';
import { AppError, appUrl, isValidEmail, newId, nowIso, randomToken, sha256, timingSafeEqualStr } from '../util';
import type { PaymentRow } from '../types';
import type { ProductRow } from './products';

/**
 * Alunos da área de membros: conta por e-mail e sem senha, matrículas, entrada e progresso.
 */

export type EnrollmentStatus = 'active' | 'blocked' | 'refunded';
export interface Student {
  id: string;
  email: string;
  name: string;
}
export interface Enrollment {
  id: string;
  product_id: string;
  merchant_id: string;
  student_id: string;
  payment_id: string | null;
  status: EnrollmentStatus;
  created_at: string;
}

export const LOGIN_MINUTES = 15;
export const ACCESS_LINK_DAYS = 7;
const SESSION_DAYS = 30;
const MAX_LOGINS_PER_HOUR = 5;
const MAX_CODE_ATTEMPTS = 5;

/* ----------------------------- Conta e matrícula ----------------------------- */

export async function upsertStudent(rawEmail: string, rawName: string): Promise<Student> {
  const email = rawEmail.trim().toLowerCase();
  if (!isValidEmail(email)) throw new AppError('Informe um e-mail válido.', 400, 'invalid_email');
  const name = rawName.trim().slice(0, 120) || email.split('@')[0];
  return (await db().first<Student>(
    `INSERT INTO students (id, email, name, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(email) DO UPDATE SET email = excluded.email RETURNING id, email, name`,
    [newId('stu'), email, name, nowIso()],
  ))!;
}

/** Libera o produto para o aluno. Se ele já tinha matrícula (bloqueada, reembolsada), ela volta a valer. */
export async function enroll(product: Pick<ProductRow, 'id' | 'merchant_id'>, student: Student, paymentId: string | null): Promise<Enrollment> {
  const now = nowIso();
  return (await db().first<Enrollment>(
    `INSERT INTO enrollments (id, product_id, merchant_id, student_id, payment_id, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'active', ?, ?)
     ON CONFLICT(product_id, student_id) DO UPDATE SET status = 'active', payment_id = COALESCE(excluded.payment_id, payment_id), updated_at = excluded.updated_at
     RETURNING *`,
    [newId('enr'), product.id, product.merchant_id, student.id, paymentId, now, now],
  ))!;
}

/** Matrícula da compra. Cria se faltar (a entrega pode ter falhado), mas não reabre a que foi bloqueada. */
export async function enrollmentForPayment(product: Pick<ProductRow, 'id' | 'merchant_id'>, p: PaymentRow): Promise<Enrollment | null> {
  if (p.status !== 'paid' || !p.customer_email) return null;
  const student = await upsertStudent(p.customer_email, p.customer_name);
  const current = await db().first<Enrollment>('SELECT * FROM enrollments WHERE product_id = ? AND student_id = ?', [product.id, student.id]);
  if (!current) return enroll(product, student, p.id);
  return current.status === 'active' ? current : null;
}

const PRODUCT_LINKS = 'SELECT link_id FROM products WHERE id = ? UNION SELECT link_id FROM product_offers WHERE product_id = ?';

/**
 * Tira o acesso que veio desta compra, a menos que o aluno tenha outra compra paga do mesmo produto.
 * 'refunded' mantém o aluno na lista; 'removed' apaga a matrícula (o e-mail da compra estava errado).
 */
export async function revokeForPayment(p: PaymentRow, how: 'refunded' | 'removed' = 'refunded'): Promise<void> {
  const e = await db().first<Enrollment & { email: string }>(
    "SELECT e.*, s.email FROM enrollments e JOIN students s ON s.id = e.student_id WHERE e.payment_id = ? AND e.status = 'active'",
    [p.id],
  );
  if (!e) return;
  const other = await db().first<{ id: string }>(
    `SELECT id FROM payments WHERE merchant_id = ? AND status = 'paid' AND id <> ? AND customer_email = ? AND payment_link_id IN (${PRODUCT_LINKS}) LIMIT 1`,
    [p.merchant_id, p.id, e.email, e.product_id, e.product_id],
  );
  if (other) await db().run('UPDATE enrollments SET payment_id = ?, updated_at = ? WHERE id = ?', [other.id, nowIso(), e.id]);
  else if (how === 'removed') await db().run('DELETE FROM enrollments WHERE id = ?', [e.id]);
  else await db().run("UPDATE enrollments SET status = 'refunded', updated_at = ? WHERE id = ?", [nowIso(), e.id]);
}

/** Compras pagas do produto cujo comprador ainda não é aluno (vendas de antes da área existir). */
export async function buyersWithoutAccess(product: ProductRow, limit = 500): Promise<PaymentRow[]> {
  return db().all<PaymentRow>(
    `SELECT p.* FROM payments p
      WHERE p.merchant_id = ? AND p.status = 'paid' AND p.customer_email IS NOT NULL AND p.payment_link_id IN (${PRODUCT_LINKS})
        AND NOT EXISTS (SELECT 1 FROM enrollments e JOIN students s ON s.id = e.student_id WHERE e.product_id = ? AND s.email = p.customer_email)
      GROUP BY p.customer_email ORDER BY MAX(p.paid_at) LIMIT ?`,
    [product.merchant_id, product.id, product.id, product.id, limit],
  );
}

/* ----------------------------- Lista do produtor ----------------------------- */

export type StudentRow = Enrollment & { email: string; name: string; last_seen_at: string | null; done: number };

export async function listStudents(productId: string, search = '', limit = 200): Promise<{ rows: StudentRow[]; total: number }> {
  const term = `%${search.trim().toLowerCase()}%`;
  const [rows, count] = await Promise.all([
    db().all<StudentRow>(
      `SELECT e.*, s.email, s.name,
              (SELECT MAX(seen_at) FROM lesson_progress g WHERE g.student_id = e.student_id AND g.product_id = e.product_id) AS last_seen_at,
              (SELECT COUNT(*) FROM lesson_progress g JOIN area_lessons l ON l.id = g.lesson_id AND l.published = 1
                WHERE g.student_id = e.student_id AND g.product_id = e.product_id AND g.done_at IS NOT NULL) AS done
         FROM enrollments e JOIN students s ON s.id = e.student_id
        WHERE e.product_id = ? AND (s.email LIKE ? OR LOWER(s.name) LIKE ?)
        ORDER BY e.created_at DESC LIMIT ?`,
      [productId, term, term, limit],
    ),
    db().first<{ n: number }>("SELECT COUNT(*) AS n FROM enrollments WHERE product_id = ? AND status = 'active'", [productId]),
  ]);
  return { rows, total: count?.n ?? 0 };
}

export async function getEnrollment(merchantId: string, id: string): Promise<(Enrollment & { email: string; name: string }) | undefined> {
  return db().first(
    'SELECT e.*, s.email, s.name FROM enrollments e JOIN students s ON s.id = e.student_id WHERE e.id = ? AND e.merchant_id = ?',
    [id, merchantId],
  );
}

export async function setEnrollmentStatus(merchantId: string, id: string, status: 'active' | 'blocked'): Promise<void> {
  const r = await db().run('UPDATE enrollments SET status = ?, updated_at = ? WHERE id = ? AND merchant_id = ?', [status, nowIso(), id, merchantId]);
  if (!r.changes) throw new AppError('Aluno não encontrado.', 404, 'not_found');
}

/* ----------------------------- Entrada ----------------------------- */

async function issueToken(studentId: string, productId: string | null, minutes: number, code: string | null): Promise<string> {
  const token = randomToken();
  const id = sha256(token);
  await db().run(
    'INSERT INTO student_tokens (id, student_id, product_id, code_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
    [id, studentId, productId, code ? sha256(`${id}:${code}`) : null, nowIso(), new Date(Date.now() + minutes * 60_000).toISOString()],
  );
  return token;
}
const loginUrl = (token: string) => `${appUrl()}/aluno/entrar?t=${encodeURIComponent(token)}`;

/** Link que entra direto na área, usado no e-mail de acesso. Vale uma vez, por 7 dias. */
export async function accessLink(studentId: string, productId: string): Promise<string> {
  return loginUrl(await issueToken(studentId, productId, ACCESS_LINK_DAYS * 1440, null));
}

/**
 * Manda o link e o código de entrada. Quem chama mostra sempre a mesma resposta, exista a conta ou não.
 * `send` existe para os testes.
 */
export async function requestLogin(rawEmail: string, send: typeof sendEmail = sendEmail): Promise<{ sent: boolean; reason?: string }> {
  const email = rawEmail.trim().toLowerCase();
  if (!isValidEmail(email)) throw new AppError('Informe um e-mail válido.', 400, 'invalid_email');
  const student = await db().first<Student & { recent: number }>(
    `SELECT s.id, s.email, s.name, (SELECT COUNT(*) FROM student_tokens t WHERE t.student_id = s.id AND t.code_hash IS NOT NULL AND t.created_at > ?) AS recent
       FROM students s WHERE s.email = ?`,
    [new Date(Date.now() - 3_600_000).toISOString(), email],
  );
  if (!student) return { sent: false, reason: 'no_account' };
  if (student.recent >= MAX_LOGINS_PER_HOUR) return { sent: false, reason: 'rate_limited' };
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  const token = await issueToken(student.id, null, LOGIN_MINUTES, code);
  const content = renderEmail({
    brand: 'ATHENYS',
    title: 'Entre na sua área de membros',
    paragraphs: [`Olá, ${student.name.split(' ')[0]}. Use o botão para entrar ou digite o código na tela de entrada.`],
    button: { label: 'Entrar agora', url: loginUrl(token) },
    code,
    notes: [`O link e o código valem por ${LOGIN_MINUTES} minutos e só funcionam uma vez.`, 'Se não foi você que pediu, ignore este e-mail.'],
  });
  const r = await send({ to: student.email, subject: `${code} é o seu código de acesso`, ...content });
  return r.ok ? { sent: true } : { sent: false, reason: r.error };
}

type Entry = { studentId: string; productId: string | null };

async function claimToken(id: string): Promise<boolean> {
  const r = await db().run('UPDATE student_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL AND expires_at > ?', [nowIso(), id, nowIso()]);
  return r.changes > 0;
}

export async function checkLoginToken(token: string): Promise<boolean> {
  if (!token) return false;
  return Boolean(await db().first('SELECT id FROM student_tokens WHERE id = ? AND used_at IS NULL AND expires_at > ?', [sha256(token), nowIso()]));
}

export async function loginWithToken(token: string): Promise<Entry> {
  const id = sha256(token || '');
  const row = await db().first<{ student_id: string; product_id: string | null }>('SELECT student_id, product_id FROM student_tokens WHERE id = ?', [id]);
  if (!row || !(await claimToken(id))) throw new AppError('Este link venceu ou já foi usado. Peça um novo com o seu e-mail.', 400, 'login_invalid');
  return { studentId: row.student_id, productId: row.product_id };
}

export async function loginWithCode(rawEmail: string, rawCode: string): Promise<Entry> {
  const wrong = new AppError('Código inválido ou vencido. Confira o último e-mail ou peça outro código.', 400, 'login_invalid');
  const code = rawCode.replace(/\D/g, '');
  if (code.length !== 6) throw wrong;
  const row = await db().first<{ id: string; student_id: string; code_hash: string }>(
    `SELECT t.id, t.student_id, t.code_hash FROM student_tokens t JOIN students s ON s.id = t.student_id
      WHERE s.email = ? AND t.code_hash IS NOT NULL AND t.used_at IS NULL AND t.expires_at > ? ORDER BY t.created_at DESC LIMIT 1`,
    [rawEmail.trim().toLowerCase(), nowIso()],
  );
  if (!row) throw wrong;
  // A tentativa conta antes de comparar: pedidos simultâneos não ganham chances extras.
  const attempt = await db().run('UPDATE student_tokens SET attempts = attempts + 1 WHERE id = ? AND attempts < ?', [row.id, MAX_CODE_ATTEMPTS]);
  if (!attempt.changes || !timingSafeEqualStr(row.code_hash, sha256(`${row.id}:${code}`)) || !(await claimToken(row.id))) throw wrong;
  return { studentId: row.student_id, productId: null };
}

/** Cria a sessão e devolve o segredo do cookie. Com `scope`, ela só abre aquele produto. */
export async function openStudentSession(studentId: string, scope: string | null): Promise<{ token: string; expires: Date }> {
  const token = randomToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  const now = nowIso();
  await Promise.all([
    db().run('INSERT INTO student_sessions (id, student_id, scope_product_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)', [sha256(token), studentId, scope, now, expires.toISOString()]),
    db().run('UPDATE students SET last_seen_at = ? WHERE id = ?', [now, studentId]),
  ]);
  return { token, expires };
}

export type StudentSession = Student & { scope: string | null };

export async function readStudentSession(token: string | undefined): Promise<StudentSession | null> {
  if (!token) return null;
  return (await db().first<StudentSession>(
    `SELECT s.id, s.email, s.name, x.scope_product_id AS scope FROM student_sessions x JOIN students s ON s.id = x.student_id WHERE x.id = ? AND x.expires_at > ?`,
    [sha256(token), nowIso()],
  )) ?? null;
}

export async function closeStudentSession(token: string | undefined): Promise<void> {
  if (token) await db().run('DELETE FROM student_sessions WHERE id = ?', [sha256(token)]);
}

/* ----------------------------- Cursos do aluno ----------------------------- */

export type StudentCourse = {
  product_id: string;
  name: string;
  image_url: string | null;
  brand_name: string;
  enrolled_at: string;
  lessons: number;
  done: number;
  last_seen_at: string | null;
};

/** Áreas que o aluno pode abrir agora. */
export async function listCourses(student: StudentSession): Promise<StudentCourse[]> {
  return db().all<StudentCourse>(
    `SELECT e.product_id, COALESCE(a.title, p.name) AS name, COALESCE(a.banner_url, p.image_url) AS image_url, m.brand_name, e.created_at AS enrolled_at,
            (SELECT COUNT(*) FROM area_lessons l WHERE l.product_id = e.product_id AND l.published = 1) AS lessons,
            (SELECT COUNT(*) FROM lesson_progress g JOIN area_lessons l ON l.id = g.lesson_id AND l.published = 1
              WHERE g.student_id = e.student_id AND g.product_id = e.product_id AND g.done_at IS NOT NULL) AS done,
            (SELECT MAX(seen_at) FROM lesson_progress g WHERE g.student_id = e.student_id AND g.product_id = e.product_id) AS last_seen_at
       FROM enrollments e
       JOIN products p ON p.id = e.product_id
       JOIN merchants m ON m.id = e.merchant_id
       JOIN member_areas a ON a.product_id = e.product_id AND a.active = 1
      WHERE e.student_id = ? AND e.status = 'active' AND (? IS NULL OR e.product_id = ?)
      ORDER BY COALESCE(last_seen_at, e.created_at) DESC`,
    [student.id, student.scope, student.scope],
  );
}

export async function activeEnrollment(student: StudentSession, productId: string): Promise<Enrollment | undefined> {
  if (student.scope && student.scope !== productId) return undefined;
  return db().first<Enrollment>(
    `SELECT e.* FROM enrollments e JOIN member_areas a ON a.product_id = e.product_id AND a.active = 1
      WHERE e.student_id = ? AND e.product_id = ? AND e.status = 'active'`,
    [student.id, productId],
  );
}

export type Progress = Map<string, { seen_at: string; done: boolean }>;

export async function getProgress(studentId: string, productId: string): Promise<Progress> {
  const rows = await db().all<{ lesson_id: string; seen_at: string; done_at: string | null }>(
    'SELECT lesson_id, seen_at, done_at FROM lesson_progress WHERE student_id = ? AND product_id = ?',
    [studentId, productId],
  );
  return new Map(rows.map((r) => [r.lesson_id, { seen_at: r.seen_at, done: Boolean(r.done_at) }]));
}

export async function markSeen(studentId: string, productId: string, lessonId: string): Promise<void> {
  await db().run(
    `INSERT INTO lesson_progress (student_id, lesson_id, product_id, seen_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(student_id, lesson_id) DO UPDATE SET seen_at = excluded.seen_at`,
    [studentId, lessonId, productId, nowIso()],
  );
}

export async function setDone(studentId: string, productId: string, lessonId: string, done: boolean): Promise<void> {
  const now = nowIso();
  await db().run(
    `INSERT INTO lesson_progress (student_id, lesson_id, product_id, seen_at, done_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(student_id, lesson_id) DO UPDATE SET seen_at = excluded.seen_at, done_at = excluded.done_at`,
    [studentId, lessonId, productId, now, done ? now : null],
  );
}

/** Quando a aula abre para este aluno. Sem prazo, já está aberta. */
export function releaseDate(enrolledAt: string, releaseDays: number): Date | null {
  if (!releaseDays) return null;
  const at = new Date(Date.parse(enrolledAt) + releaseDays * 86_400_000);
  return at.getTime() > Date.now() ? at : null;
}
