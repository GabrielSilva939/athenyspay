import { getMaterialFile, readMaterialBytes } from '@/lib/domain/area';
import { releaseDate } from '@/lib/domain/students';
import { courseAccess } from '@/lib/student-auth';

export const dynamic = 'force-dynamic';

/** Arquivo da aula. Só baixa quem tem acesso ao curso, com a aula publicada e já liberada (ou a loja, na prévia). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const missing = () => new Response('Arquivo não encontrado.', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  const file = await getMaterialFile(id);
  if (!file) return missing();
  const access = await courseAccess(file.product_id);
  if (!access) return missing();
  const { enrollment } = access;
  if (enrollment && (!file.published || releaseDate(enrollment.created_at, file.release_days))) return missing();
  const ascii = file.filename.normalize('NFD').replace(/[^\x20-\x7e]/g, '').replace(/["\\]/g, '') || 'material';
  return new Response(new Uint8Array(await readMaterialBytes(file)), {
    headers: {
      'content-type': file.mime,
      'content-disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.filename).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}
