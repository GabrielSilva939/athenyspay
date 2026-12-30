import Link from 'next/link';
import { requireMerchant } from '@/lib/auth';
import { createChargeAction } from '../../actions';
import { Flash, PageHead } from '@/components/ui';
import { activeAcquirer } from '@/lib/domain/pix-route';
import { canOperate } from '@/lib/domain/users';

export const dynamic = 'force-dynamic';

export default async function NewChargePage({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const { merchant } = await requireMerchant();
  const [sp, acquirer] = await Promise.all([searchParams, activeAcquirer(merchant.id)]);
  const needsPayer = !!acquirer?.needsPayer;
  const needsPhone = !!acquirer?.needsPhone;
  const approved = canOperate(merchant);

  return (
    <>
      <Link className="ed-back" href="/dashboard/cobrancas">← Cobranças</Link>
      <PageHead title="Nova cobrança Pix" description="Gere um QR Code e um código copia e cola para o seu cliente pagar." />
      <Flash erro={sp.erro} />
      {!approved ? (
        <div className="notice">Sua conta ainda não está aprovada. Envie seu cadastro em <Link href="/dashboard/cadastro">Cadastro</Link>.</div>
      ) : null}
      <div className="card" style={{ maxWidth: 560 }}>
        <form action={createChargeAction}>
          <div className="form-row">
            <label>
              Valor (R$)
              <input name="amount" required inputMode="decimal" placeholder="100,00" />
            </label>
            <label>
              Nome do comprador
              <input name="customer" required minLength={2} maxLength={120} placeholder="Ana Souza" />
            </label>
          </div>
          <div className="form-row">
            <label>
              E-mail{needsPayer ? '' : ' (opcional)'}
              <input name="email" type="email" required={needsPayer} placeholder="cliente@email.com" />
            </label>
            <label>
              CPF/CNPJ{needsPayer ? '' : ' (opcional)'}
              <input name="document" required={needsPayer} inputMode="numeric" placeholder="000.000.000-00" />
            </label>
          </div>
          {needsPayer ? (
            <label>
              Celular com DDD{needsPhone ? '' : ' (recomendado)'}
              <input name="phone" type="tel" required={needsPhone} inputMode="tel" maxLength={20} placeholder="(11) 90000-0000" />
            </label>
          ) : null}
          <label>
            Descrição
            <input name="description" maxLength={200} placeholder="Pedido 1234" />
          </label>
          {acquirer?.label ? (
            <p className="small">
              Sai pela <b>{acquirer.label}</b>{needsPayer ? `, que exige ${needsPhone ? 'o e-mail, o celular' : 'o e-mail'} e o CPF ou CNPJ de quem paga` : ''}. <Link href="/dashboard/adquirentes">Trocar</Link>
            </p>
          ) : null}
          <div className="row">
            <button className="btn-primary" type="submit" disabled={!approved}>
              Gerar cobrança
            </button>
            <Link className="btn" href="/dashboard/cobrancas">
              Cancelar
            </Link>
          </div>
        </form>
      </div>
    </>
  );
}
