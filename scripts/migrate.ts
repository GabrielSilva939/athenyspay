import { db, migrate } from '../src/lib/db';
import { checkEncryptionKey } from '../src/lib/domain/encryption';

async function main() {
  await migrate();
  await checkEncryptionKey();
  console.log(`[migrate] Schema aplicado com sucesso (driver: ${db().driver}).`);
}

main().catch((err) => {
  console.error('[migrate] Falhou:', err);
  process.exit(1);
});
