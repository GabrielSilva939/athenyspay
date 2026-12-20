# Mapa de integração Pix (referência, sem segredos)

Fonte: documentação pública da API de referência (tichupay.com/docs), lida em dezembro de 2026. Nenhuma credencial deste documento é real.

## Autenticação
- Header `x-api-key` em todas as rotas autenticadas.
- Chave gerada em: Dashboard → Integrações → API Keys. Chaves de produção começam com um prefixo `live`, as de teste com `test`.
- Segredo de webhook gerado em: Dashboard → Integrações → Webhooks.
- Formato: JSON com `Content-Type: application/json`. Datas em ISO 8601, UTC.

## Criar cobrança Pix
`POST /api/pix/create`

Campos usados nos exemplos: `amount` (reais, decimal), `description`, `external_id` (idempotência por pedido), `webhook_url`. Suporta `splits` para dividir o valor entre subcontas.

## Consultar cobrança
`GET /api/pix/{id}`: aceita o UUID interno, o `txid` do gateway ou o `external_id`.

## Subcontas e splits
- Listar: `GET /api/shops`. Detalhe: `GET /api/shops/{id}`.
- Saldo: `GET /api/shops/{id}/balance`. Transações: `GET /api/shops/{id}/transactions`.
- Saque da subconta: `POST /api/shops/{id}/withdraw` (cooldown de 5 minutos entre saques).
- Saque da carteira principal: `POST /api/withdrawals`, `GET /api/withdrawals`.
- Saldo da carteira principal: `GET /api/wallet`.

## Clientes e KYC
- Clientes montados a partir do campo `customer` das cobranças: `GET /api/customers`, `GET /api/customers/{id}`.
- Verificação KYC por CPF/CNPJ com cobrança Pix de R$ 2,00: `POST /api/kyc/verify`, `GET /api/kyc/verify/{id}`.

## Pix Automático (assinaturas)
- Criar, listar, consultar, cancelar: `/api/pix-automatico/subscriptions`.
- Valor variável: `POST .../{id}/next-amount` antes de cada ciclo.
- Resumo e ciclos: `GET /api/pix-automatico/summary`, `GET /api/pix-automatico/charges`.

## Outras moedas (fora do escopo da ChacalPay Pix)
- USD, EUR, GBP: `/api/international/...`. MXN (SPEI): `/api/spei/...`. COP e CLP: `/api/latam/...`.

## Webhooks
- Enviados para a `webhook_url` da cobrança ou para as URLs cadastradas.
- Eventos principais: `payment.confirmed`, `cashout.success`, `cashout.failed`, `refund.completed`, eventos `pix_automatico.*`.
- Responder HTTP 200. Em timeout ou resposta não 2xx, a entrega é reenviada.
- Validação: header `x-webhook-signature` no formato `t=<unix>,v1=<hmac>`. O HMAC-SHA256 é calculado sobre `t` + `.` + corpo bruto, com o segredo do webhook. Aceitar só timestamps com até 300 segundos de diferença. Comparar com `timingSafeEqual`.

## O que a ChacalPay precisa para cobrar Pix de verdade
- Um provedor de pagamentos ou banco com contrato próprio da ChacalPay, que gere o QR/BR Code e confirme o recebimento. O que existe hoje no projeto é o fluxo interno de cobranças, com confirmação simulada.
- Credenciais desse provedor, guardadas só nas variáveis de ambiente da Vercel, nunca no código nem no chat.
- Webhook próprio com validação de assinatura, como descrito acima.
- Conciliação do razão (ledger) a partir dos eventos confirmados do provedor.
