import { checkDirectPath, db, migrate } from '../src/lib/db';
import { checkEncryptionKey } from '../src/lib/domain/encryption';

async function main() {
  await checkDirectPath();
  await migrate();
  await checkEncryptionKey();
  // Leituras juntas (src/lib/db.ts): cada uma tem de receber a própria resposta. Se não, a versão nova não entra no ar.
  const got = await Promise.all([1, 2, 3].map((n) => db().first<{ n: number }>('SELECT ? + 0 AS n', [n])));
  if (got.some((r, i) => Number(r?.n) !== i + 1)) throw new Error(`Leituras juntas voltaram trocadas: ${JSON.stringify(got)}`);
  console.log(`[migrate] Schema aplicado com sucesso (driver: ${db().driver}).`);
}

main().catch((err) => {
  console.error('[migrate] Falhou:', err);
  process.exit(1);
});
