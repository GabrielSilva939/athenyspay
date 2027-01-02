import { runAfterResponse } from '../background';
import { db } from '../db';
import type { ChargeRequest, ChargeResult, PixProvider } from '../providers';
import { AppError, newId, nowIso } from '../util';
import { alertOnce } from './alerts';
import { canCharge, type PixNeeds } from './pix-route';
import { assertProviderReady, newTxid } from './provider';

/** Com outra adquirente esperando, quem demora mais que isso conta como recusa. A última da fila tem o tempo dela. */
const WAIT_MS = 8000;
let waitMs = WAIT_MS;
/** Só nos testes. */
export const setChargeWaitForTests = (ms = WAIT_MS): void => { waitMs = ms; };

const invalidCustomer = (err: unknown): boolean => err instanceof AppError && err.code === 'invalid_customer';

function inTime<T>(work: Promise<T>): Promise<T> {
  // A resposta que chegar atrasada é descartada: aquele Pix nunca foi mostrado a ninguém.
  work.catch(() => {});
  let timer: NodeJS.Timeout;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('demorou para responder')), waitMs); });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/**
 * Gera o Pix na primeira adquirente da fila e, se ela não conseguir, tenta a próxima, sem o comprador perceber.
 * Dado errado do comprador não é recusa: volta para ele corrigir. A reserva que exige um dado que ele não informou fica de fora;
 * se só ela sobrou e existe um formulário na tela (`canAsk`), o dado é pedido em vez de a venda se perder.
 */
export async function createCharge(
  merchantId: string,
  routes: PixProvider[],
  input: Omit<ChargeRequest, 'txid' | 'subaccountRef'>,
  missing: PixNeeds,
  canAsk: boolean,
): Promise<{ provider: PixProvider; txid: string; charge: ChargeResult }> {
  const queue = routes.filter((p, i) => i === 0 || canCharge(p, missing));
  const failed: { provider: string; err: unknown }[] = [];
  for (const [i, provider] of queue.entries()) {
    const txid = newTxid();
    try {
      const subaccountRef = await assertProviderReady(merchantId, provider);
      const work = provider.createCharge({ ...input, txid, subaccountRef });
      const charge = await (i < queue.length - 1 ? inTime(work) : work);
      if (failed.length) await reportFailures(merchantId, failed, provider.name);
      return { provider, txid, charge };
    } catch (err) {
      if (i === 0 && invalidCustomer(err)) throw err;
      failed.push({ provider: provider.name, err });
    }
  }
  await reportFailures(merchantId, failed, null);
  const customer = failed.find((f) => invalidCustomer(f.err));
  if (customer) throw customer.err;
  if (canAsk && queue.length < routes.length) {
    throw new AppError(missing.payer ? 'Para gerar este Pix, informe também o e-mail e o CPF ou CNPJ.' : 'Para gerar este Pix, informe também o celular com DDD.', 400, 'invalid_customer');
  }
  throw failed[0].err;
}

/** Guarda quem recusou e avisa a equipe, depois de o comprador receber a resposta. O nome do parceiro fica só no servidor. */
function reportFailures(merchantId: string, failed: { provider: string; err: unknown }[], savedBy: string | null): Promise<void> {
  const rows = failed.map((f, i) => ({ ...f, first: i === 0 })).filter((f) => !invalidCustomer(f.err)).map((f) => ({ provider: f.provider, first: f.first ? 1 : 0, reason: f.err instanceof Error ? f.err.message.slice(0, 200) : 'erro desconhecido' }));
  return runAfterResponse(async () => {
    if (!rows.length) return;
    const now = nowIso();
    await db().run(
      `INSERT INTO pix_route_failures (id, merchant_id, provider, saved_by, first, reason, created_at) VALUES ${rows.map(() => '(?, ?, ?, ?, ?, ?, ?)').join(', ')}`,
      rows.flatMap((r) => [newId('prf'), merchantId, r.provider, savedBy, r.first, r.reason, now]),
    );
    for (const r of rows) {
      await alertOnce('provider.charge_failed', r.provider, { reason: r.reason }, {
        title: 'Adquirente recusou uma venda',
        body: savedBy ? 'A próxima da fila gerou o Pix no lugar dela. Veja em Rotas.' : 'Nenhuma outra da fila conseguiu gerar o Pix. Veja em Rotas.',
      });
    }
  });
}
