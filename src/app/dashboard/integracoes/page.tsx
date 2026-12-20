import Link from 'next/link';
import { requireMerchant } from '@/lib/auth';
import { CopyButton } from '@/components/client-ui';
import { PageHead } from '@/components/ui';
import { appUrl } from '@/lib/util';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Integrações' };

type Platform = { name: string; status: 'ready' | 'waiting'; text: string };

const PLATFORMS: Platform[] = [
  {
    name: 'Checkout Athenys',
    status: 'ready',
    text: 'Nativo. Cada produto ou link já tem checkout próprio com order bump, cupom, pixels, contador, garantia e depoimentos.',
  },
  {
    name: 'Zedy',
    status: 'waiting',
    text: 'Na Zedy os gateways são integrações nativas do painel deles. Para o Athenys aparecer lá, a Zedy precisa cadastrar a integração. Envie a mensagem abaixo para o comercial ou suporte da Zedy.',
  },
  {
    name: 'Outros checkouts e lojas',
    status: 'waiting',
    text: 'Qualquer plataforma que aceite gateway próprio (por API) pode integrar o Athenys com a documentação abaixo. Plataformas fechadas precisam criar a integração do lado delas, como a Zedy.',
  },
];

export default async function IntegrationsPage() {
  const { merchant } = await requireMerchant();
  const base = appUrl();
  const message = `Olá, equipe Zedy!

Somos da ${merchant.brand_name}, loja que usa o Athenys Pay como gateway de pagamentos Pix. Gostaríamos de ter o Athenys Pay disponível como gateway nativo no painel da Zedy, assim como vocês já oferecem outros gateways.

A API do Athenys Pay já está pronta para integração:
• Autenticação por chave secreta (Authorization: Bearer sk_...)
• Criar cobrança Pix: POST ${base}/api/v1/payments (retorna QR Code e Pix copia e cola)
• Consultar cobrança: GET ${base}/api/v1/payments/{id}
• Estorno: POST ${base}/api/v1/payments/{id}/refund
• Webhooks no mesmo formato da Cakto ({ secret, event, data }), com os eventos pix_gerado, purchase_approved, pix_expirado e refund, assinados com HMAC SHA-256
• Produtos e links de pagamento: GET ${base}/api/v1/products e ${base}/api/v1/payment-links
• Especificação OpenAPI: ${base}/api/v1/openapi.json

Do lado do lojista, a configuração seria colar a chave secreta da API no painel da Zedy. Podemos ajudar com testes no ambiente de vocês.

Obrigado!`;

  return (
    <>
      <PageHead title="Integrações" description="Use o Athenys como gateway em checkouts e plataformas de terceiros." />

      <div className="card">
        <h2>Plataformas</h2>
        {PLATFORMS.map((p) => (
          <div className="list-item" key={p.name} style={{ alignItems: 'flex-start' }}>
            <div style={{ minWidth: 0 }}>
              <strong>{p.name}</strong>{' '}
              <span className={`badge ${p.status === 'ready' ? 'badge-success' : 'badge-warn'}`}>{p.status === 'ready' ? 'Ativo' : 'Depende da plataforma'}</span>
              <div className="small muted" style={{ marginTop: 4 }}>{p.text}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-2">
        <div className="card">
          <h2>Mensagem para a Zedy</h2>
          <p className="small muted">Pronta para copiar e enviar por e-mail ou WhatsApp.</p>
          <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12.5 }}>{message}</pre>
          <CopyButton text={message} label="Copiar mensagem" className="btn btn-primary" />
        </div>
        <div className="card">
          <h2>O que a plataforma precisa</h2>
          <ol className="small" style={{ paddingLeft: 18, lineHeight: 1.7 }}>
            <li>Uma chave secreta da sua conta, criada em <Link href="/dashboard/api-keys">Chaves de API</Link>.</li>
            <li>Um endpoint de webhook da plataforma, cadastrado em <Link href="/dashboard/webhooks">Webhooks</Link>, para saber quando o Pix foi pago.</li>
            <li>A <Link href="/dashboard/docs">Documentação da API</Link> ou a especificação OpenAPI:</li>
          </ol>
          <div className="row">
            <code className="small mono" style={{ wordBreak: 'break-all' }}>{base}/api/v1/openapi.json</code>
            <CopyButton text={`${base}/api/v1/openapi.json`} label="Copiar" />
          </div>
        </div>
      </div>
    </>
  );
}
