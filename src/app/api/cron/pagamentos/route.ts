import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { runDueWork } from '@/lib/domain/due-work';
import { timingSafeEqualStr } from '@/lib/util';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * O relógio da Cloudflare (cloudflare/banco/worker.js) chama a cada minuto: a venda é confirmada mesmo sem painel
 * nem página de Pix abertos. A senha é derivada da chave do banco, que nunca viaja nesta chamada.
 */
export async function POST(req: Request) {
  const key = process.env.DB_WORKER_KEY?.trim();
  const given = (req.headers.get('authorization') ?? '').replace(/^Bearer /, '');
  if (!key || !timingSafeEqualStr(crypto.createHmac('sha256', key).update('relogio:pagamentos').digest('hex'), given)) return new NextResponse(null, { status: 404 });
  try {
    const result = await runDueWork(80);
    return NextResponse.json(result, { headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    console.error('Conferência de cada minuto falhou:', err instanceof Error ? err.message : '');
    return new NextResponse(null, { status: 500 });
  }
}
