import { handleElevaWebhook } from '@/lib/providers/eleva-webhook';

export const dynamic = 'force-dynamic';

export const POST = (req: Request) => handleElevaWebhook('eleva', req);
