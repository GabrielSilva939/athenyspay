import { db } from '../db';
import { AppError, newId, nowIso } from '../util';
import { audit } from './audit';
import { routesFor, savePixOrder } from './pix-route';

/**
 * Teste A/B de adquirentes: as vendas da conta se dividem meio a meio entre duas, e o vendedor vê qual converte mais.
 * Quem divide é pixRoutesOrThrow. Aqui fica começar, terminar e o placar.
 */

/** Antes disso a diferença ainda pode ser sorte. */
const MIN_SALES = 50;
/** Mais exigente que o usual (1,96), porque o vendedor olha o placar várias vezes durante o teste. */
const SURE_Z = 2.3;

export interface AbSide {
  id: string;
  label: string;
  /** Vendas que já terminaram: pagas, vencidas ou perdidas porque a adquirente recusou. */
  done: number;
  paid: number;
  cents: number;
  rate: number | null;
  /** Ainda no prazo para pagar. */
  open: number;
  /** Vezes em que ela não gerou o Pix. */
  refused: number;
  /** Desligada pela equipe ou retirada da conta. */
  paused: boolean;
}

export interface AbTest {
  startedAt: string;
  sides: [AbSide, AbSide];
  /** Com a diferença já confiável, o número de quem ganhou. */
  winner: string | null;
  /** Quantas vendas faltam, no mínimo, para dar para confiar. */
  missing: number;
}

/** A diferença entre as duas conversões é maior do que a sorte explica? */
export function abWinner(a: Pick<AbSide, 'done' | 'paid'>, b: Pick<AbSide, 'done' | 'paid'>): 'a' | 'b' | null {
  if (a.done < MIN_SALES || b.done < MIN_SALES) return null;
  const all = (a.paid + b.paid) / (a.done + b.done);
  const error = Math.sqrt(all * (1 - all) * (1 / a.done + 1 / b.done));
  const z = error ? (a.paid / a.done - b.paid / b.done) / error : 0;
  return z >= SURE_Z ? 'a' : z <= -SURE_Z ? 'b' : null;
}

/** O teste que está rodando, com o placar. Uma venda que a outra teve de salvar conta contra quem recusou e não conta a favor de quem salvou. */
export async function currentAbTest(merchantId: string): Promise<AbTest | null> {
  const { routes, test } = await routesFor(merchantId);
  if (!test) return null;
  const [info, sales, lost] = await Promise.all([
    db().first<{ started_at: string }>('SELECT started_at FROM pix_ab_tests WHERE id = ?', [test.id]),
    db().all<{ provider: string; total: number; open: number; paid: number; cents: number; refused: number }>(
      `SELECT s.provider, COUNT(*) AS total, SUM(p.status = 'pending' AND p.expires_at > ?) AS open,
              SUM(p.paid_at IS NOT NULL AND r.provider = s.provider) AS paid, SUM(CASE WHEN p.status = 'paid' AND r.provider = s.provider THEN p.amount_cents ELSE 0 END) AS cents,
              SUM(r.provider <> s.provider) AS refused
         FROM pix_ab_sales s JOIN payments p ON p.id = s.payment_id JOIN payment_provider_refs r ON r.payment_id = p.id
        WHERE s.test_id = ? GROUP BY s.provider`,
      [nowIso(), test.id],
    ),
    db().all<{ provider: string; n: number }>(
      `SELECT provider, COUNT(*) AS n FROM pix_route_failures
        WHERE merchant_id = ? AND first = 1 AND saved_by IS NULL AND created_at >= (SELECT started_at FROM pix_ab_tests WHERE id = ?) GROUP BY provider`,
      [merchantId, test.id],
    ),
  ]);
  const side = (provider: string): AbSide => {
    const s = sales.find((x) => x.provider === provider) ?? { total: 0, open: 0, paid: 0, cents: 0, refused: 0 };
    const gone = lost.find((x) => x.provider === provider)?.n ?? 0;
    const route = routes.find((r) => r.provider === provider);
    const done = s.total - s.open + gone;
    return { id: route?.id ?? '', label: route?.label ?? 'Adquirente retirada', done, paid: s.paid, cents: s.cents, rate: done ? s.paid / done : null, open: s.open, refused: s.refused + gone, paused: !route?.on };
  };
  const sides: [AbSide, AbSide] = [side(test.pair[0]), side(test.pair[1])];
  const winner = abWinner(...sides);
  return { startedAt: info!.started_at, sides, winner: winner && sides[winner === 'a' ? 0 : 1].id, missing: sides.reduce((n, s) => n + Math.max(0, MIN_SALES - s.done), 0) };
}

export async function startAbTest(merchantId: string, ids: string[], actorId: string): Promise<void> {
  const { routes, test } = await routesFor(merchantId);
  if (test) throw new AppError('Já existe um teste rodando. Encerre ele antes de começar outro.', 409, 'ab_running');
  const pair = [...new Set(ids)].map((id) => routes.find((r) => r.id === id && r.on));
  if (pair.length !== 2 || !pair[0] || !pair[1]) throw new AppError('Escolha duas adquirentes que estejam funcionando.', 400, 'invalid_route');
  // Dois cliques ao mesmo tempo: o índice único deixa só um teste por conta.
  const r = await db().run('INSERT OR IGNORE INTO pix_ab_tests (id, merchant_id, a, b, started_at) VALUES (?, ?, ?, ?, ?)', [newId('abt'), merchantId, pair[0].provider, pair[1].provider, nowIso()]);
  if (r.changes) await audit({ merchantId, actorType: 'merchant', actorId, action: 'pix_ab.started', target: merchantId, details: { pair: pair.map((p) => p!.provider) } });
}

/** Termina o teste. Com `keep`, a escolhida passa a ser a primeira da fila; sem ela, volta a ordem de antes. */
export async function endAbTest(merchantId: string, keep: string | null, actorId: string): Promise<void> {
  const { routes, test } = await routesFor(merchantId);
  if (!test) return;
  const winner = keep ? routes.find((r) => r.id === keep && test.pair.includes(r.provider)) : null;
  if (keep && !winner) throw new AppError('Esta adquirente não faz parte do teste.', 400, 'invalid_route');
  // A ordem muda antes: se ela falhar, o teste continua e dá para tentar de novo.
  if (winner) await savePixOrder(merchantId, [winner.id], actorId);
  await db().run('UPDATE pix_ab_tests SET ended_at = ?, winner = ? WHERE id = ? AND ended_at IS NULL', [nowIso(), winner?.provider ?? null, test.id]);
  await audit({ merchantId, actorType: 'merchant', actorId, action: 'pix_ab.ended', target: merchantId, details: { winner: winner?.provider ?? null } });
}
