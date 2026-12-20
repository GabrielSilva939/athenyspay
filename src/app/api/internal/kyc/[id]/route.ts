import { getCurrentUser, getActiveAccess, getAdminSession } from '@/lib/auth';
import { readKycFile } from '@/lib/domain/kyc';
import { hasPermission } from '@/lib/permissions';

export const dynamic = 'force-dynamic';

/** GET — documento KYC. Só o admin ou quem gerencia o cadastro da loja dona do arquivo podem baixar. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Admin entra pelo painel (cookie próprio); lojista pela sessão normal.
  const admin = await getAdminSession();
  const user = admin ?? (await getCurrentUser());
  if (!user) return new Response('Não autenticado', { status: 401 });
  const file = await readKycFile(id);
  if (!file) return new Response('Não encontrado', { status: 404 });
  if (user.role !== 'admin') {
    // Documentos pessoais: só dono ou quem gerencia o cadastro (settings.manage) da loja dona do arquivo.
    const access = await getActiveAccess(user.id);
    if (!access || access.merchantId !== file.merchantId || !hasPermission(access.role, 'settings.manage')) {
      return new Response('Não encontrado', { status: 404 });
    }
  }
  const safeName = file.filename.replace(/"/g, '');
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      'content-type': file.mime,
      'content-disposition': `inline; filename="${safeName}"`,
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
      'x-sha256': file.sha256,
    },
  });
}
