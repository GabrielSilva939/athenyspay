import { requireMerchant } from '@/lib/auth';
import { listPayments } from '@/lib/domain/payments';
import { parseDateParam } from '@/lib/util';
import type { PaymentStatus } from '@/lib/types';

export const dynamic = 'force-dynamic';

const STATUSES = ['pending', 'paid', 'expired', 'refunded'];

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** GET /dashboard/cobrancas/exportar — CSV (separador ;, compatível com Excel em pt-BR). */
export async function GET(req: Request) {
  const { merchant } = await requireMerchant();
  const url = new URL(req.url);
  const status = url.searchParams.get('status') ?? '';
  const search = url.searchParams.get('q') ?? '';
  const de = url.searchParams.get('de');
  const ate = url.searchParams.get('ate');
  let createdFrom: string | undefined;
  let createdTo: string | undefined;
  try {
    if (de) createdFrom = parseDateParam(de, 'de', false);
    if (ate) createdTo = parseDateParam(ate, 'ate', true);
  } catch {
    return new Response('Período inválido.', { status: 400 });
  }
  const rows = await listPayments({
    merchantId: merchant.id,
    status: (STATUSES.includes(status) ? status : '') as PaymentStatus | '',
    search,
    createdFrom,
    createdTo,
    limit: 500,
  });
  const header = ['ID', 'Criada em', 'Status', 'Cliente', 'E-mail', 'Descrição', 'Valor (R$)', 'Taxa (R$)', 'Líquido (R$)', 'Pago em', 'Reembolsada em'];
  const money = (c: number) => (c / 100).toFixed(2).replace('.', ',');
  const lines = rows.map((p) =>
    [
      p.id,
      new Date(p.created_at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
      p.status,
      p.customer_name,
      p.customer_email,
      p.description,
      money(p.amount_cents),
      money(p.fee_cents),
      money(p.amount_cents - p.fee_cents),
      p.paid_at ? new Date(p.paid_at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '',
      p.refunded_at ? new Date(p.refunded_at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '',
    ]
      .map(csvCell)
      .join(';'),
  );
  const body = '\uFEFF' + [header.join(';'), ...lines].join('\r\n') + '\r\n';
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(body, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="vendas-${stamp}.csv"`,
    },
  });
}
