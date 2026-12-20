import { db, migrate } from '../src/lib/db';

async function main() {
  await migrate();
  console.log(`[migrate] Schema aplicado com sucesso (driver: ${db().driver}).`);
}

main().catch((err) => {
  console.error('[migrate] Falhou:', err);
  process.exit(1);
});
