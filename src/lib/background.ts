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
