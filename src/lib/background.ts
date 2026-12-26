import { after } from 'next/server';

/**
 * Roda uma tarefa depois da resposta, sem fazer o comprador esperar (a Vercel mantém a função viva até terminar).
 * Fora de uma requisição (testes, scripts) espera a tarefa terminar aqui mesmo.
 */
export async function runAfterResponse(task: () => Promise<unknown>): Promise<void> {
  const safe = async () => {
    try {
      await task();
    } catch (err) {
      console.error('Tarefa em segundo plano falhou:', err instanceof Error ? err.message : err);
    }
  };
  try {
    after(safe);
  } catch {
    await safe();
  }
}

/** Roda várias tarefas juntas: uma falha é registrada e não impede as outras. */
export async function allDone(tasks: Promise<unknown>[]): Promise<void> {
  for (const r of await Promise.allSettled(tasks)) {
    if (r.status === 'rejected') console.error('Tarefa em segundo plano falhou:', r.reason instanceof Error ? r.reason.message : r.reason);
  }
}
