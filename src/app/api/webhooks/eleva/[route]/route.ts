import { handleElevaWebhook } from '@/lib/providers/eleva-webhook';

export const dynamic = 'force-dynamic';

/** As outras contas da Eleva: cada uma tem o seu endereço, para o aviso ser conferido com o token certo. */
export async function POST(req: Request, { params }: { params: Promise<{ route: string }> }) {
  return handleElevaWebhook((await params).route, req);
}
