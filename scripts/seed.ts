import { db, migrate } from '../src/lib/db';
import { hashPassword, newId, nowIso } from '../src/lib/util';
import { registerMerchant, getMerchantByUserId, assertApproved } from '../src/lib/domain/users';
import { createPayment, markPaid } from '../src/lib/domain/payments';
import { createPaymentLink } from '../src/lib/domain/links';
import { setSetting } from '../src/lib/domain/settings';
import { updateProfile, reviewMerchant } from '../src/lib/domain/merchants';

/**
 * Cria o administrador inicial e, em desenvolvimento, uma loja de demonstração.
 * Em produção é obrigatório definir ADMIN_EMAIL e ADMIN_PASSWORD.
 */
async function main() {
  await migrate();
  const isProd = process.env.NODE_ENV === 'production';
  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@chacalpay.test').toLowerCase();
  let adminPassword = process.env.ADMIN_PASSWORD;
  if (!adminPassword) {
    if (isProd) throw new Error('Defina ADMIN_PASSWORD para criar o administrador em produção.');
    adminPassword = 'teste123';
  }

  if (process.env.PIX_KEY) await setSetting('pix_key', process.env.PIX_KEY);

  const existingAdmin = await db().first('SELECT id FROM users WHERE email = ?', [adminEmail]);
  if (!existingAdmin) {
    await db().run('INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
      newId('usr'),
      adminEmail,
      'Administrador ChacalPay',
      hashPassword(adminPassword),
      'admin',
      nowIso(),
    ]);
    console.log(`[seed] Administrador criado: ${adminEmail}`);
  } else {
    console.log(`[seed] Administrador já existe: ${adminEmail}`);
  }

  if (!isProd && process.env.SEED_DEMO !== 'false') {
    const demoEmail = 'demo@chacalpay.test';
    const existing = await db().first<{ id: string }>('SELECT id FROM users WHERE email = ?', [demoEmail]);
    if (!existing) {
      const { merchantId } = await registerMerchant({ name: 'Loja Demonstração', email: demoEmail, password: 'demo1234' });
      await updateProfile(merchantId, {
        brandName: 'Loja Demonstração',
        legalName: 'Loja Demonstração Comércio LTDA',
        document: '11222333000181',
        website: 'https://exemplo.com.br',
        phone: '31999990000',
        withdrawalPixKey: 'demo@chacalpay.test',
      });
      await db().run("UPDATE merchants SET status = 'under_review' WHERE id = ?", [merchantId]);
      const adminId = (await db().first<{ id: string }>('SELECT id FROM users WHERE email = ?', [adminEmail]))!.id;
      await reviewMerchant(merchantId, 'approve', adminId, 'Dados de demonstração');

      const approved = (await getMerchantByUserId((await db().first<{ id: string }>('SELECT id FROM users WHERE email = ?', [demoEmail]))!.id))!;
      assertApproved(approved);
      const names = ['Ana Souza', 'Bruno Lima', 'Carla Mendes', 'Diego Rocha', 'Elisa Prado'];
      for (let i = 0; i < 12; i++) {
        const name = names[i % names.length];
        const { payment } = await createPayment(approved, {
          amountCents: [1990, 4990, 9900, 15000, 2500][i % 5],
          description: `Pedido de demonstração ${i + 1}`,
          customerName: name,
          customerEmail: `${name.split(' ')[0].toLowerCase()}@exemplo.com`,
          actor: { type: 'merchant' },
        });
        if (i % 3 !== 2) await markPaid(payment.id, 'simulation');
        // Espalha as datas pelos últimos 7 dias para o gráfico e a lista ficarem realistas.
        const createdAt = new Date(Date.now() - (i * 9 + 3) * 3_600_000).toISOString();
        const paidAt = i % 3 !== 2 ? new Date(Date.now() - (i * 9 + 2) * 3_600_000).toISOString() : null;
        await db().run('UPDATE payments SET created_at = ?, paid_at = ? WHERE id = ?', [createdAt, paidAt, payment.id]);
      }
      await createPaymentLink(merchantId, 'Curso online', 'Acesso vitalício ao curso', 29700, adminId);
      await createPaymentLink(merchantId, 'Camiseta oficial', 'Tamanhos P ao GG', 8990, adminId);
      console.log(`[seed] Loja de demonstração criada: ${demoEmail} / demo1234`);
    } else {
      console.log(`[seed] Loja de demonstração já existe: ${demoEmail}`);
    }
  }

  console.log('[seed] Concluído.');
}

main().catch((err) => {
  console.error('[seed] Falhou:', err);
  process.exit(1);
});
