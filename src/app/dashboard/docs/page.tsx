import Link from 'next/link';
import { ApiDocs } from '@/components/api-docs';
import { PageHead } from '@/components/ui';
import { requireMerchant } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function DocsPage() {
  await requireMerchant();
  return (
    <>
      <PageHead
        title="Documentação da API"
        description="Referência completa para integrar sua aplicação. Todos os valores monetários são inteiros em centavos."
        actions={
          <>
            <Link className="btn-sm" href="/docs" target="_blank">Abrir a versão sem login</Link>
            <Link className="btn-sm btn-quiet" href="/api/v1/openapi.json">Baixar OpenAPI (JSON)</Link>
          </>
        }
      />
      <ApiDocs keysHref="/dashboard/api-keys" />
    </>
  );
}
