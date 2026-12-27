'use server';

import { redirect } from 'next/navigation';
import { requirePermission } from '@/lib/auth';
import { runAfterResponse } from '@/lib/background';
import {
  addMaterial,
  createLesson,
  createModule,
  deleteLesson,
  deleteMaterial,
  deleteModule,
  moveItem,
  saveAppearance,
  setLessonPublished,
  updateLesson,
  updateModule,
} from '@/lib/domain/area';
import { addStudent, releasePastBuyers, resendInvite } from '@/lib/domain/delivery';
import { processOutbox } from '@/lib/domain/notifications';
import { getProduct, type ProductRow } from '@/lib/domain/products';
import { setEnrollmentStatus } from '@/lib/domain/students';
import { assertApproved } from '@/lib/domain/users';
import type { MerchantRow } from '@/lib/types';
import { AppError, errorMessage } from '@/lib/util';

const str = (fd: FormData, key: string) => String(fd.get(key) ?? '').trim();
const on = (fd: FormData, key: string) => fd.get(key) === 'on';

type Ctx = { merchant: MerchantRow; userId: string; productId: string };

/**
 * Roda a ação com a permissão conferida e volta para a tela com o resultado.
 * `to` recebe o que a ação devolveu, para abrir, por exemplo, a aula recém-criada.
 */
async function run<T>(fd: FormData, page: string, ok: string | ((r: T) => string), task: (ctx: Ctx) => Promise<T>, to?: (r: T) => string): Promise<never> {
  const productId = str(fd, 'productId');
  const base = `/dashboard/produtos/${encodeURIComponent(productId)}/membros`;
  let result: T;
  try {
    const { merchant, user } = await requirePermission('links.manage');
    result = await task({ merchant, userId: user.id, productId });
  } catch (err) {
    redirect(`${base}${page}?erro=${encodeURIComponent(errorMessage(err))}`);
  }
  const message = typeof ok === 'function' ? ok(result) : ok;
  redirect(`${base}${to ? to(result) : page}${message ? `?ok=${encodeURIComponent(message)}` : ''}`);
}

async function product({ merchant, productId }: Ctx): Promise<ProductRow> {
  const p = await getProduct(merchant.id, productId);
  if (!p) throw new AppError('Produto não encontrado.', 404, 'not_found');
  return p;
}
const lessonPage = (fd: FormData) => `/aula/${encodeURIComponent(str(fd, 'lessonId'))}`;

/* ----------------------------- Conteúdo ----------------------------- */

export async function createModuleAction(fd: FormData) {
  await run(fd, '', 'Módulo criado.', (c) => createModule(c.merchant.id, c.productId, str(fd, 'title'), c.userId));
}
export async function updateModuleAction(fd: FormData) {
  await run(fd, '', 'Módulo salvo.', (c) =>
    updateModule(c.merchant.id, c.productId, str(fd, 'moduleId'), { title: str(fd, 'title'), cover: str(fd, 'imageData'), removeCover: on(fd, 'removeImage') }));
}
export async function deleteModuleAction(fd: FormData) {
  await run(fd, '', 'Módulo excluído.', (c) => deleteModule(c.merchant.id, c.productId, str(fd, 'moduleId'), c.userId));
}
export async function moveItemAction(fd: FormData) {
  await run(fd, '', '', (c) => moveItem(c.merchant.id, c.productId, str(fd, 'kind') === 'module' ? 'module' : 'lesson', str(fd, 'itemId'), str(fd, 'dir') === 'up' ? 'up' : 'down'));
}
export async function createLessonAction(fd: FormData) {
  await run(fd, '', 'Aula criada como rascunho. Coloque o conteúdo e publique.', (c) => createLesson(c.merchant.id, c.productId, str(fd, 'moduleId'), str(fd, 'title'), c.userId), (id) => `/aula/${id}`);
}
export async function togglePublishedAction(fd: FormData) {
  const publish = str(fd, 'published') !== '1';
  await run(fd, '', publish ? 'Aula publicada.' : 'Aula voltou para rascunho.', (c) => setLessonPublished(c.merchant.id, c.productId, str(fd, 'lessonId'), publish));
}
export async function updateLessonAction(fd: FormData) {
  await run(fd, lessonPage(fd), 'Aula salva.', (c) =>
    updateLesson(c.merchant.id, c.productId, str(fd, 'lessonId'), {
      title: str(fd, 'title'),
      videoUrl: str(fd, 'videoUrl'),
      body: str(fd, 'body'),
      releaseDays: str(fd, 'releaseDays'),
      published: on(fd, 'published'),
      moduleId: str(fd, 'moduleId'),
    }, c.userId));
}
export async function deleteLessonAction(fd: FormData) {
  await run(fd, lessonPage(fd), 'Aula excluída.', (c) => deleteLesson(c.merchant.id, c.productId, str(fd, 'lessonId'), c.userId), () => '');
}
export async function addMaterialAction(fd: FormData) {
  await run(fd, lessonPage(fd), 'Material adicionado.', async (c) => {
    const file = fd.get('file');
    const upload = file instanceof File && file.size > 0 ? { name: file.name, bytes: Buffer.from(await file.arrayBuffer()) } : undefined;
    return addMaterial(c.merchant.id, c.productId, str(fd, 'lessonId'), { title: str(fd, 'title'), url: str(fd, 'url'), file: upload }, c.userId);
  });
}
export async function deleteMaterialAction(fd: FormData) {
  await run(fd, lessonPage(fd), 'Material excluído.', (c) => deleteMaterial(c.merchant.id, c.productId, str(fd, 'materialId')));
}

/* ----------------------------- Aparência ----------------------------- */

export async function saveAppearanceAction(fd: FormData) {
  await run(fd, '/aparencia', 'Aparência salva.', (c) =>
    saveAppearance(c.merchant.id, c.productId, {
      title: str(fd, 'title'),
      description: str(fd, 'description'),
      accent: str(fd, 'accent'),
      banner: str(fd, 'imageData'),
      removeBanner: on(fd, 'removeImage'),
    }, c.userId));
}

/* ----------------------------- Alunos ----------------------------- */

const inviteMessage = (done: string) => (sent: boolean) => (sent ? `${done} O e-mail de acesso foi enviado.` : `${done} O e-mail de acesso está na fila e sai na próxima tentativa.`);

export async function addStudentAction(fd: FormData) {
  await run(fd, '/alunos', inviteMessage('Aluno adicionado.'), async (c) => {
    assertApproved(c.merchant);
    return addStudent(c.merchant, await product(c), str(fd, 'email'), str(fd, 'name'), c.userId);
  });
}
export async function resendInviteAction(fd: FormData) {
  await run(fd, '/alunos', inviteMessage('Pronto.'), async (c) => resendInvite(c.merchant, await product(c), str(fd, 'enrollmentId')));
}
export async function toggleStudentAction(fd: FormData) {
  const block = str(fd, 'status') === 'active';
  await run(fd, '/alunos', block ? 'Acesso bloqueado.' : 'Acesso liberado.', (c) => setEnrollmentStatus(c.merchant.id, str(fd, 'enrollmentId'), block ? 'blocked' : 'active'));
}
export async function releasePastBuyersAction(fd: FormData) {
  await run(fd, '/alunos', ({ released, left }: { released: number; left: number }) => `${released} ${released === 1 ? 'comprador liberado' : 'compradores liberados'}.${left ? ` Faltam ${left}: clique de novo para continuar.` : ''}`, async (c) => {
    assertApproved(c.merchant);
    const r = await releasePastBuyers(c.merchant, await product(c), c.userId);
    await runAfterResponse(() => processOutbox(r.released + 5));
    return r;
  });
}
