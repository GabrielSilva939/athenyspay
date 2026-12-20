# Integração Pix com a Efí: estrutura pronta

Status: **código pronto e testado localmente, desligado por padrão.** Nada muda para os lojistas atuais enquanto `PIX_PROVIDER` não for `efi`.

## Como funciona

```
Lojista → cadastro + documentos → aprovação (admin)
        → criação da subconta no parceiro (API)        [capacidade: subaccount]
Comprador → Pix → cobrança criada no parceiro,
          com divisão para a subconta do lojista        [capacidade: split]
Conciliação → consulta da cobrança no parceiro (cron)
Saque → Pix da subconta para a chave do titular         [capacidade: payout]
```

A plataforma só fala com a interface `PixProvider` (`src/lib/providers/types.ts`). Trocar de parceiro é escrever outro adaptador.

## Regra de segurança do modelo

Cada capacidade começa **desligada** no adaptador da Efí. Enquanto estiver desligada:

| Operação | Comportamento |
|---|---|
| Criar subconta | Lojista fica como `pending` com o motivo registrado. A aprovação não é desfeita. |
| Criar cobrança | Recusada (503). Cobrança **sem divisão** deixaria o dinheiro inteiro na conta da plataforma, o que o modelo não permite. |
| Cobrança com lojista sem subconta ativa | Recusada (409). |
| Saque | Recusado (503) com mensagem clara. |

Quando a Efí confirmar uma capacidade, a mudança é uma linha em `src/lib/providers/efi.ts` (`capabilities`) e a implementação do método correspondente.

## Variáveis de ambiente (somente na Vercel)

| Variável | Para que serve |
|---|---|
| `PIX_PROVIDER` | `efi` liga o parceiro. Vazio = modo atual. |
| `EFI_CLIENT_ID` / `EFI_CLIENT_SECRET` | Credenciais da aplicação (uma para Homologação, outra para Produção). |
| `EFI_CERT_P12_BASE64` | Certificado .p12 em base64. Baixado uma vez, na criação. |
| `EFI_CERT_PASSWORD` | Senha do certificado. Vazia, no padrão da Efí. |
| `EFI_PIX_KEY` | Chave Pix da conta integradora. |
| `EFI_SANDBOX` | `true` (padrão) usa `pix-h.api.efipay.com.br`. |

Gerar o certificado em base64 (sem colar o resultado no chat):
`base64 -w0 certificado.p12`

## O que já foi testado

- 75 testes automatizados (`npm test`): modo atual intacto, cobrança pelo parceiro, conciliação com valor divergente, erro isolado na conciliação, bloqueio sem split, bloqueio sem subconta, saque bloqueado, configuração só por ambiente.
- Cliente da Efí contra servidor local com **mTLS**: token com Basic Auth, certificado de cliente apresentado em todas as chamadas, corpo de cobrança no formato da API Pix, leitura de cobrança paga com valor e identificador fim a fim, e recusa sem certificado.
- Build do Next.js sem erros.

**Não testado:** contra a API real da Efí. Não há credenciais.

## Perguntas para a Efí (para a conversa)

1. **Subconta por API:** existe endpoint para criar a conta de um terceiro (lojista) por API, com KYC feito por vocês a partir dos nossos documentos? Qual o prazo e o custo?
2. **Split Pix:** a divisão de uma cobrança Pix pode ir para a conta Efí de um lojista criado por nós? Quais campos são obrigatórios? Dá para configurar a taxa da plataforma por transação?
3. **Restante do split:** se a soma das partes for menor que 100%, o restante vai para a conta integradora? Confirmem no sandbox.
4. **Estorno:** a devolução de um Pix dividido sai de onde? Se a subconta já sacou, quem responde?
5. **Saque por API:** a plataforma pode disparar Pix da subconta do lojista para a chave do titular? Limite, prazo e custo?
6. **Limites:** há limite por transação Pix para contas de terceiros?
7. **Webhook:** o webhook de cobrança paga exige mTLS no nosso servidor? Vocês aceitam a consulta da cobrança (`GET /v2/cob/{txid}`) como confirmação, sem webhook? (Vamos usar consulta no cron de qualquer forma.)
8. **Sandbox:** dá para testar split e subconta no sandbox? Precisamos de duas contas de teste?
9. **Tarifas:** tarifa por cobrança paga, por split, por subconta e por saque, em Homologação e Produção.
10. **Contrato:** qual é o modelo jurídico entre a Efí, a ChacalPay e os lojistas? Quem é o responsável perante o Banco Central pelos recebimentos?

## Pendências internas

- **Estorno e reembolso no modo parceiro:** ainda não implementados. Dependem da resposta 4.
- **Ledger:** no modo parceiro, o saldo que a plataforma mostra precisa virar espelho da subconta. Hoje ele é o controle interno. Antes de ligar, decidir se o ledger continua como registro ou se é substituído pelo do parceiro.
- **Pix estático do modo atual:** continua existindo para não quebrar quem já usa. Desligar só depois da migração.
- **Cobrança criada e falha de banco:** se a cobrança for criada no parceiro e o registro local falhar, fica uma cobrança órfã no parceiro. Tratar com um job de limpeza quando a Efí confirmar o cancelamento.
- **Publicação:** o deploy roda `db:migrate` no banco de produção. As mudanças de esquema são só tabelas novas (`provider_accounts`, `payment_provider_refs`), mas precisam de autorização antes de publicar.
