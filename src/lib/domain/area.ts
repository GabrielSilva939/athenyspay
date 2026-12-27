import { db } from '../db';
import { AppError, newId, nowIso } from '../util';
import { lessonVideo } from '../lesson-video';
import { audit } from './audit';
import { parseImage } from './images';
import { safeFilename } from './kyc';
import { getProduct, type ProductRow } from './products';

/**
 * Área de membros Athenys, lado do produtor: aparência, módulos, aulas e materiais.
 * Toda escrita confere que o produto é da loja. Os alunos ficam em students.ts.
 */

export interface MemberArea {
  product_id: string;
  merchant_id: string;
  active: number;
  title: string | null;
  description: string | null;
  banner_url: string | null;
  accent_color: string | null;
}
export interface Material {
  id: string;
  lesson_id: string;
  title: string;
  url: string | null;
  filename: string | null;
  size_bytes: number;
}
export interface Lesson {
  id: string;
  module_id: string;
  title: string;
  video_url: string | null;
  body: string | null;
  published: number;
  release_days: number;
  position: number;
}
/** Aula na lista do curso, sem o texto (que pode ser grande e só a página da aula usa). */
export type LessonItem = Omit<Lesson, 'body'>;
export interface AreaModule {
  id: string;
  title: string;
  cover_url: string | null;
  position: number;
  lessons: LessonItem[];
}

export const MAX_FILE_BYTES = 3 * 1024 * 1024;
const CHUNK_CHARS = 600_000; // base64 por linha, dentro do limite do D1
const MAX_MODULES = 60;
const MAX_LESSONS = 500;
const MAX_MATERIALS = 20;
const MAX_IMAGES = 80;

/* ----------------------------- Produto e canal ----------------------------- */

async function ownProduct(merchantId: string, productId: string): Promise<ProductRow> {
  const product = await getProduct(merchantId, productId);
  if (!product) throw new AppError('Produto não encontrado.', 404, 'not_found');
  return product;
}

export async function getArea(productId: string): Promise<MemberArea | undefined> {
  return db().first<MemberArea>('SELECT * FROM member_areas WHERE product_id = ?', [productId]);
}

/** Liga ou desliga a área do produto. Desligar guarda aulas e alunos: ligar de novo traz tudo de volta. */
export async function setAreaActive(merchantId: string, productId: string, active: boolean): Promise<void> {
  const now = nowIso();
  if (!active) {
    await db().run('UPDATE member_areas SET active = 0, updated_at = ? WHERE product_id = ? AND merchant_id = ? AND active = 1', [now, productId, merchantId]);
    return;
  }
  await db().run(
    `INSERT INTO member_areas (product_id, merchant_id, active, created_at, updated_at) VALUES (?, ?, 1, ?, ?)
     ON CONFLICT(product_id) DO UPDATE SET active = 1, updated_at = excluded.updated_at`,
    [productId, merchantId, now, now],
  );
}

export async function saveAppearance(
  merchantId: string,
  productId: string,
  input: { title: string; description: string; accent: string; banner?: string; removeBanner?: boolean },
  actorId: string,
): Promise<void> {
  await ownProduct(merchantId, productId);
  const accent = input.accent.trim();
  if (accent && !/^#[0-9a-f]{6}$/i.test(accent)) throw new AppError('Cor inválida.', 400, 'invalid_area');
  const banner = input.banner ? await saveImage(productId, input.banner) : undefined;
  await db().run(
    `UPDATE member_areas SET title = ?, description = ?, accent_color = ?, updated_at = ?${banner || input.removeBanner ? ', banner_url = ?' : ''} WHERE product_id = ?`,
    [
      input.title.trim().slice(0, 100) || null,
      input.description.trim().slice(0, 400) || null,
      accent || null,
      nowIso(),
      ...(banner || input.removeBanner ? [banner ?? null] : []),
      productId,
    ],
  );
  await removeUnusedImages(productId);
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'area.appearance_updated', target: productId });
}

/* ----------------------------- Imagens ----------------------------- */

async function saveImage(productId: string, dataUrl: string): Promise<string> {
  const img = parseImage(dataUrl);
  const count = await db().first<{ n: number }>('SELECT COUNT(*) AS n FROM area_images WHERE product_id = ?', [productId]);
  if ((count?.n ?? 0) >= MAX_IMAGES) throw new AppError('Esta área já tem muitas imagens.', 400, 'too_many_images');
  const id = newId('aim');
  await db().run('INSERT INTO area_images (id, product_id, mime, data, created_at) VALUES (?, ?, ?, ?, ?)', [id, productId, img.mime, img.data, nowIso()]);
  return `/api/public/area-imagem/${id}`;
}

async function removeUnusedImages(productId: string): Promise<void> {
  await db().run(
    `DELETE FROM area_images WHERE product_id = ?
       AND '/api/public/area-imagem/' || id NOT IN (
         SELECT banner_url FROM member_areas WHERE product_id = ? AND banner_url IS NOT NULL
         UNION SELECT cover_url FROM area_modules WHERE product_id = ? AND cover_url IS NOT NULL)`,
    [productId, productId, productId],
  );
}

export async function getAreaImage(id: string): Promise<{ mime: string; data: string } | undefined> {
  return db().first<{ mime: string; data: string }>('SELECT mime, data FROM area_images WHERE id = ?', [id]);
}

/* ----------------------------- Conteúdo ----------------------------- */

/** Módulos com as aulas, em ordem. O aluno só recebe as publicadas (e os módulos que têm alguma). */
export async function getContent(productId: string, onlyPublished = false): Promise<AreaModule[]> {
  const [modules, lessons] = await Promise.all([
    db().all<Omit<AreaModule, 'lessons'>>('SELECT id, title, cover_url, position FROM area_modules WHERE product_id = ? ORDER BY position, created_at', [productId]),
    db().all<LessonItem>(
      `SELECT id, module_id, title, video_url, published, release_days, position FROM area_lessons
        WHERE product_id = ?${onlyPublished ? ' AND published = 1' : ''} ORDER BY position, created_at`,
      [productId],
    ),
  ]);
  const tree = modules.map((m) => ({ ...m, lessons: lessons.filter((l) => l.module_id === m.id) }));
  return onlyPublished ? tree.filter((m) => m.lessons.length) : tree;
}

export async function listMaterials(lessonId: string): Promise<Material[]> {
  return db().all<Material>('SELECT id, lesson_id, title, url, filename, size_bytes FROM area_materials WHERE lesson_id = ? ORDER BY created_at', [lessonId]);
}

function cleanTitle(raw: string, what: string): string {
  const t = raw.trim();
  if (t.length < 2 || t.length > 120) throw new AppError(`Dê um nome ${what} (2 a 120 caracteres).`, 400, 'invalid_area');
  return t;
}

export async function createModule(merchantId: string, productId: string, title: string, actorId: string): Promise<string> {
  await ownProduct(merchantId, productId);
  const clean = cleanTitle(title, 'ao módulo');
  const count = await db().first<{ n: number; last: number | null }>('SELECT COUNT(*) AS n, MAX(position) AS last FROM area_modules WHERE product_id = ?', [productId]);
  if ((count?.n ?? 0) >= MAX_MODULES) throw new AppError(`O limite é de ${MAX_MODULES} módulos por produto.`, 400, 'too_many_modules');
  const id = newId('amd');
  await db().run('INSERT INTO area_modules (id, product_id, title, position, created_at) VALUES (?, ?, ?, ?, ?)', [id, productId, clean, (count?.last ?? 0) + 1, nowIso()]);
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'area.module_created', target: id });
  return id;
}

export async function updateModule(merchantId: string, productId: string, moduleId: string, input: { title: string; cover?: string; removeCover?: boolean }): Promise<void> {
  await ownProduct(merchantId, productId);
  const title = cleanTitle(input.title, 'ao módulo');
  const cover = input.cover ? await saveImage(productId, input.cover) : undefined;
  const changeCover = Boolean(cover || input.removeCover);
  const r = await db().run(
    `UPDATE area_modules SET title = ?${changeCover ? ', cover_url = ?' : ''} WHERE id = ? AND product_id = ?`,
    [title, ...(changeCover ? [cover ?? null] : []), moduleId, productId],
  );
  if (!r.changes) throw new AppError('Módulo não encontrado.', 404, 'not_found');
  if (changeCover) await removeUnusedImages(productId);
}

export async function deleteModule(merchantId: string, productId: string, moduleId: string, actorId: string): Promise<void> {
  await ownProduct(merchantId, productId);
  const lessons = await db().first<{ n: number }>('SELECT COUNT(*) AS n FROM area_lessons WHERE module_id = ? AND product_id = ?', [moduleId, productId]);
  if (lessons?.n) throw new AppError('Este módulo ainda tem aulas. Exclua ou mova as aulas antes.', 409, 'module_not_empty');
  await db().run('DELETE FROM area_modules WHERE id = ? AND product_id = ?', [moduleId, productId]);
  await removeUnusedImages(productId);
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'area.module_deleted', target: moduleId });
}

export async function createLesson(merchantId: string, productId: string, moduleId: string, title: string, actorId: string): Promise<string> {
  await ownProduct(merchantId, productId);
  const clean = cleanTitle(title, 'à aula');
  const row = await db().first<{ ok: number; n: number; last: number | null }>(
    `SELECT (SELECT COUNT(*) FROM area_modules WHERE id = ? AND product_id = ?) AS ok,
            (SELECT COUNT(*) FROM area_lessons WHERE product_id = ?) AS n,
            (SELECT MAX(position) FROM area_lessons WHERE module_id = ?) AS last`,
    [moduleId, productId, productId, moduleId],
  );
  if (!row?.ok) throw new AppError('Módulo não encontrado.', 404, 'not_found');
  if (row.n >= MAX_LESSONS) throw new AppError(`O limite é de ${MAX_LESSONS} aulas por produto.`, 400, 'too_many_lessons');
  const id = newId('als');
  const now = nowIso();
  await db().run('INSERT INTO area_lessons (id, product_id, module_id, title, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [id, productId, moduleId, clean, (row.last ?? 0) + 1, now, now]);
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'area.lesson_created', target: id });
  return id;
}

export async function getLesson(productId: string, lessonId: string): Promise<Lesson | undefined> {
  return db().first<Lesson>('SELECT id, module_id, title, video_url, body, published, release_days, position FROM area_lessons WHERE id = ? AND product_id = ?', [lessonId, productId]);
}

export async function updateLesson(
  merchantId: string,
  productId: string,
  lessonId: string,
  input: { title: string; videoUrl: string; body: string; releaseDays: string; published: boolean; moduleId: string },
  actorId: string,
): Promise<void> {
  await ownProduct(merchantId, productId);
  const lesson = await getLesson(productId, lessonId);
  if (!lesson) throw new AppError('Aula não encontrada.', 404, 'not_found');
  const video = input.videoUrl.trim();
  if (video && !lessonVideo(video)) {
    throw new AppError('Não reconheci este vídeo. Cole o link do YouTube, Vimeo, Google Drive, Panda Video, Bunny ou de um arquivo .mp4.', 400, 'invalid_video');
  }
  const days = input.releaseDays.trim() ? Number(input.releaseDays) : 0;
  if (!Number.isInteger(days) || days < 0 || days > 365) throw new AppError('Informe de 0 a 365 dias para liberar a aula.', 400, 'invalid_area');
  let position = lesson.position;
  if (input.moduleId !== lesson.module_id) {
    const target = await db().first<{ last: number | null }>(
      'SELECT (SELECT MAX(position) FROM area_lessons WHERE module_id = m.id) AS last FROM area_modules m WHERE m.id = ? AND m.product_id = ?',
      [input.moduleId, productId],
    );
    if (!target) throw new AppError('Módulo não encontrado.', 404, 'not_found');
    position = (target.last ?? 0) + 1;
  }
  await db().run(
    'UPDATE area_lessons SET title = ?, video_url = ?, body = ?, release_days = ?, published = ?, module_id = ?, position = ?, updated_at = ? WHERE id = ?',
    [cleanTitle(input.title, 'à aula'), video || null, input.body.trim().slice(0, 20_000) || null, days, input.published ? 1 : 0, input.moduleId, position, nowIso(), lessonId],
  );
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'area.lesson_updated', target: lessonId, details: { published: input.published } });
}

export async function setLessonPublished(merchantId: string, productId: string, lessonId: string, published: boolean): Promise<void> {
  await ownProduct(merchantId, productId);
  const r = await db().run('UPDATE area_lessons SET published = ?, updated_at = ? WHERE id = ? AND product_id = ?', [published ? 1 : 0, nowIso(), lessonId, productId]);
  if (!r.changes) throw new AppError('Aula não encontrada.', 404, 'not_found');
}

export async function deleteLesson(merchantId: string, productId: string, lessonId: string, actorId: string): Promise<void> {
  await ownProduct(merchantId, productId);
  if (!(await getLesson(productId, lessonId))) throw new AppError('Aula não encontrada.', 404, 'not_found');
  await db().run('DELETE FROM area_file_chunks WHERE material_id IN (SELECT id FROM area_materials WHERE lesson_id = ?)', [lessonId]);
  await db().run('DELETE FROM area_materials WHERE lesson_id = ?', [lessonId]);
  await db().run('DELETE FROM lesson_progress WHERE lesson_id = ?', [lessonId]);
  await db().run('DELETE FROM area_lessons WHERE id = ?', [lessonId]);
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'area.lesson_deleted', target: lessonId });
}

/** Sobe ou desce um módulo, ou uma aula dentro do módulo dela. Na ponta da lista não faz nada. */
export async function moveItem(merchantId: string, productId: string, kind: 'module' | 'lesson', id: string, dir: 'up' | 'down'): Promise<void> {
  await ownProduct(merchantId, productId);
  const table = kind === 'module' ? 'area_modules' : 'area_lessons';
  const rows = await db().all<{ id: string; position: number }>(
    kind === 'module'
      ? 'SELECT id, position FROM area_modules WHERE product_id = ? ORDER BY position, created_at'
      : 'SELECT id, position FROM area_lessons WHERE module_id = (SELECT module_id FROM area_lessons WHERE id = ? AND product_id = ?) ORDER BY position, created_at',
    kind === 'module' ? [productId] : [id, productId],
  );
  const from = rows.findIndex((r) => r.id === id);
  const to = from + (dir === 'up' ? -1 : 1);
  if (from < 0) throw new AppError('Item não encontrado.', 404, 'not_found');
  if (to < 0 || to >= rows.length) return;
  [rows[from], rows[to]] = [rows[to], rows[from]];
  // Regrava só o que mudou: em geral, os dois trocados.
  await Promise.all(rows.map((r, i) => (r.position === i + 1 ? null : db().run(`UPDATE ${table} SET position = ? WHERE id = ?`, [i + 1, r.id]))));
}

/* ----------------------------- Materiais ----------------------------- */

/** Identifica o arquivo pelo conteúdo. ZIP cobre também Word, Excel, PowerPoint e EPUB. */
function fileMime(b: Buffer): string | null {
  const head = b.subarray(0, 4).toString('latin1');
  if (head === '%PDF') return 'application/pdf';
  if (head === 'PK\x03\x04') return 'application/zip';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (head === '\x89PNG') return 'image/png';
  return null;
}

export async function addMaterial(
  merchantId: string,
  productId: string,
  lessonId: string,
  input: { title: string; url?: string; file?: { name: string; bytes: Buffer } },
  actorId: string,
): Promise<string> {
  await ownProduct(merchantId, productId);
  if (!(await getLesson(productId, lessonId))) throw new AppError('Aula não encontrada.', 404, 'not_found');
  const count = await db().first<{ n: number }>('SELECT COUNT(*) AS n FROM area_materials WHERE lesson_id = ?', [lessonId]);
  if ((count?.n ?? 0) >= MAX_MATERIALS) throw new AppError(`O limite é de ${MAX_MATERIALS} materiais por aula.`, 400, 'too_many_materials');

  const id = newId('amt');
  const now = nowIso();
  if (input.file) {
    const { bytes } = input.file;
    if (bytes.length > MAX_FILE_BYTES) throw new AppError('Arquivo acima de 3 MB. Para arquivos maiores, use um link (Google Drive, Dropbox).', 413, 'file_too_large');
    const mime = fileMime(bytes);
    if (!mime) throw new AppError('Formato não aceito. Envie PDF, ZIP, EPUB, Word, Excel, PowerPoint, JPG ou PNG.', 415, 'invalid_type');
    const filename = safeFilename(input.file.name);
    const b64 = bytes.toString('base64');
    const parts: string[] = [];
    for (let i = 0; i < b64.length; i += CHUNK_CHARS) parts.push(b64.slice(i, i + CHUNK_CHARS));
    await db().run(
      'INSERT INTO area_materials (id, product_id, lesson_id, title, filename, mime, size_bytes, chunks, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [id, productId, lessonId, input.title.trim().slice(0, 120) || filename, filename, mime, bytes.length, parts.length, now],
    );
    try {
      await Promise.all(parts.map((data, seq) => db().run('INSERT INTO area_file_chunks (material_id, seq, data) VALUES (?, ?, ?)', [id, seq, data])));
    } catch (err) {
      // Não deixa arquivo pela metade.
      await db().run('DELETE FROM area_file_chunks WHERE material_id = ?', [id]);
      await db().run('DELETE FROM area_materials WHERE id = ?', [id]);
      throw err;
    }
  } else {
    let url: URL;
    try {
      url = new URL((input.url ?? '').trim());
    } catch {
      throw new AppError('Escolha um arquivo ou cole um link completo, começando com https://', 400, 'invalid_material');
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new AppError('Use um link http(s).', 400, 'invalid_material');
    await db().run('INSERT INTO area_materials (id, product_id, lesson_id, title, url, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
      id, productId, lessonId, input.title.trim().slice(0, 120) || url.hostname, url.toString().slice(0, 1000), now,
    ]);
  }
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'area.material_added', target: id });
  return id;
}

export async function deleteMaterial(merchantId: string, productId: string, materialId: string): Promise<void> {
  await ownProduct(merchantId, productId);
  const own = await db().first('SELECT id FROM area_materials WHERE id = ? AND product_id = ?', [materialId, productId]);
  if (!own) return;
  await db().run('DELETE FROM area_file_chunks WHERE material_id = ?', [materialId]);
  await db().run('DELETE FROM area_materials WHERE id = ?', [materialId]);
}

export type MaterialMeta = { id: string; product_id: string; lesson_id: string; filename: string; mime: string; chunks: number; published: number; release_days: number };

export async function getMaterialFile(id: string): Promise<MaterialMeta | undefined> {
  return db().first<MaterialMeta>(
    `SELECT m.id, m.product_id, m.lesson_id, m.filename, m.mime, m.chunks, l.published, l.release_days
       FROM area_materials m JOIN area_lessons l ON l.id = m.lesson_id WHERE m.id = ? AND m.filename IS NOT NULL`,
    [id],
  );
}

export async function readMaterialBytes(file: MaterialMeta): Promise<Buffer> {
  const parts = await db().all<{ data: string }>('SELECT data FROM area_file_chunks WHERE material_id = ? ORDER BY seq', [file.id]);
  if (parts.length !== file.chunks) throw new AppError('Arquivo incompleto no armazenamento.', 500, 'file_corrupt');
  return Buffer.from(parts.map((p) => p.data).join(''), 'base64');
}
