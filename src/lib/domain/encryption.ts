import { db } from '../db';
import { CHECK_COLUMN, encryptionOn, seal, SEALED_FIELDS, SEALED_PREFIX, unseal } from '../vault';

const CHECK_VALUE = 'athenyspay';
const BATCH = 25;

const plain = (column: string) => `${column} IS NOT NULL AND ${column} <> '' AND substr(${column}, 1, ${SEALED_PREFIX.length}) <> '${SEALED_PREFIX}'`;

/**
 * Roda a cada publicação, antes de o site novo entrar no ar. Se o banco já tem dados cifrados e a chave
 * sumiu ou é outra, a publicação falha e a versão anterior continua funcionando.
 */
export async function checkEncryptionKey(): Promise<void> {
  const on = encryptionOn();
  const saved = await db().first<{ value: string }>('SELECT value FROM settings WHERE key = ?', [CHECK_COLUMN]);
  if (saved) {
    if (!on) throw new Error('DATA_ENCRYPTION_KEY não está configurada, mas o banco já tem dados cifrados com ela. Recoloque a chave antes de publicar.');
    if (unseal(saved.value, CHECK_COLUMN) !== CHECK_VALUE) throw new Error('DATA_ENCRYPTION_KEY não confere com os dados do banco.');
  } else if (on) {
    await db().run('INSERT INTO settings (key, value) VALUES (?, ?)', [CHECK_COLUMN, seal(CHECK_VALUE, CHECK_COLUMN)]);
  }
}

/** Quantos valores sensíveis ainda estão sem a criptografia da Athenys. */
export async function countUnprotected(): Promise<number> {
  const counts = await Promise.all(
    SEALED_FIELDS.map((f) => db().first<{ n: number }>(`SELECT ${f.columns.map((c) => `COALESCE(SUM(CASE WHEN ${plain(c)} THEN 1 ELSE 0 END), 0)`).join(' + ')} AS n FROM ${f.table}`)),
  );
  return counts.reduce((sum, r) => sum + Number(r?.n ?? 0), 0);
}

/**
 * Cifra o que foi gravado antes da chave existir. Pode ser interrompida e repetida: cada valor só é trocado
 * depois de conferir que abre igual ao original, e só se ninguém o mudou nesse meio-tempo.
 */
export async function protectExisting(budgetMs = 8_000): Promise<{ converted: number; left: number }> {
  if (!encryptionOn()) return { converted: 0, left: await countUnprotected() };
  const deadline = Date.now() + budgetMs;
  let converted = 0;
  for (const { table, pk, columns } of SEALED_FIELDS) {
    for (const column of columns) {
      while (Date.now() < deadline) {
        const rows = await db().all<Record<string, string | number>>(`SELECT ${[...pk, column].join(', ')} FROM ${table} WHERE ${plain(column)} LIMIT ${BATCH}`);
        const done = await Promise.all(rows.map(async (row) => {
          const original = String(row[column]);
          const sealed = seal(original, column);
          if (unseal(sealed, column) !== original) throw new Error(`Conferência falhou em ${table}.${column}. O original foi mantido.`);
          // Pedaços de documento nunca mudam: basta conferir que ainda não foram cifrados, sem mandar o texto duas vezes.
          const large = original.length > 10_000;
          const r = await db().run(
            `UPDATE ${table} SET ${column} = ? WHERE ${pk.map((k) => `${k} = ?`).join(' AND ')} AND ${large ? plain(column) : `${column} = ?`}`,
            [sealed, ...pk.map((k) => row[k]), ...(large ? [] : [original])],
          );
          return r.changes;
        }));
        const changed = done.reduce((a, b) => a + b, 0);
        converted += changed;
        if (rows.length < BATCH || changed === 0) break;
      }
    }
  }
  return { converted, left: await countUnprotected() };
}
