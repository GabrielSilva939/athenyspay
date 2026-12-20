/**
 * Cria (ou promove) o administrador principal. Uso único, na implantação.
 *   ADMIN_EMAIL=... ADMIN_NAME="..." npx tsx scripts/bootstrap-admin.ts
 * A senha é gerada aqui e impressa uma única vez. Ela não é gravada em arquivo nem em variável.
 * Para banco D1 (produção), defina CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_D1_DATABASE_ID e CLOUDFLARE_API_TOKEN antes.
 */
import { migrate } from '../src/lib/db';
import { bootstrapRootAdmin, generatePassword } from '../src/lib/domain/admins';

async function main() {
  const email = process.env.ADMIN_EMAIL?.trim();
  const name = process.env.ADMIN_NAME?.trim() || 'Administrador principal';
  if (!email) throw new Error('Defina ADMIN_EMAIL.');
  await migrate();
  const password = generatePassword();
  const id = await bootstrapRootAdmin(email, name, password);
  console.log(`[bootstrap] Administrador principal pronto: ${email} (id ${id})`);
  console.log(`[bootstrap] Senha inicial (mostrada uma vez): ${password}`);
  console.log('[bootstrap] Troque a senha em Minha conta no primeiro acesso.');
}

main().catch((err) => {
  console.error('[bootstrap] Falhou:', err instanceof Error ? err.message : err);
  process.exit(1);
});
