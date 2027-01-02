/** Exemplos do guia da documentação aberta. Ficam aqui para serem testados do jeito que a pessoa copia. */
export function createPixExamples(base: string) {
  const curl = `curl -X POST ${base}/payments \\
  -H "Authorization: Bearer CHAVE_DO_VENDEDOR" \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: pedido-1234" \\
  -d '{
    "amount": 19700,
    "customer": {
      "name": "NOME",
      "email": "EMAIL",
      "document": "CPF",
      "phone": "CELULAR"
    },
    "external_reference": "pedido-1234",
    "postback_url": "https://sua-plataforma.com/avisos"
  }'`;

  const node = `const resposta = await fetch("${base}/payments", {
  method: "POST",
  headers: {
    "Authorization": "Bearer " + chaveDoVendedor,
    "Content-Type": "application/json",
    "Idempotency-Key": pedido.id,
  },
  body: JSON.stringify({
    amount: pedido.valorEmCentavos,
    customer: {
      name: pedido.nome,
      email: pedido.email,
      document: pedido.cpf,
      phone: pedido.celular,
    },
    external_reference: pedido.id,
    postback_url: "https://sua-plataforma.com/avisos",
  }),
});
const cobranca = await resposta.json();`;

  const php = `$ch = curl_init("${base}/payments");
curl_setopt_array($ch, [
  CURLOPT_POST => true,
  CURLOPT_RETURNTRANSFER => true,
  CURLOPT_HTTPHEADER => [
    "Authorization: Bearer " . $chaveDoVendedor,
    "Content-Type: application/json",
    "Idempotency-Key: " . $pedido["id"],
  ],
  CURLOPT_POSTFIELDS => json_encode([
    "amount" => $pedido["valor_em_centavos"],
    "customer" => [
      "name" => $pedido["nome"],
      "email" => $pedido["email"],
      "document" => $pedido["cpf"],
      "phone" => $pedido["celular"],
    ],
    "external_reference" => $pedido["id"],
    "postback_url" => "https://sua-plataforma.com/avisos",
  ]),
]);
$cobranca = json_decode(curl_exec($ch), true);`;

  return [
    { id: 'curl', label: 'cURL', text: curl },
    { id: 'node', label: 'Node.js', text: node },
    { id: 'php', label: 'PHP', text: php },
  ];
}

export const checkKeyExample = (base: string) => `curl "${base}/payments?limit=1" \\
  -H "Authorization: Bearer CHAVE_DO_VENDEDOR"

# 200: chave certa, pode conectar
# 401: chave errada ou revogada`;

export const PIX_RESPONSE = `{
  "id": "pay_...",
  "status": "pending",
  "amount_cents": 19700,
  "pix": {
    "copy_paste_code": "00020126...6304ABCD",
    "qr_code_url": "https://.../qr.png",
    "qr_code_base64": "data:image/png;base64,...",
    "expires_at": "2027-02-01T12:00:00.000Z"
  }
}`;

export const PAID_NOTICE = `{
  "id": "evt_...",
  "type": "payment.paid",
  "data": {
    "id": "pay_...",
    "status": "paid",
    "amount_cents": 19700,
    "metadata": {
      "external_reference": "pedido-1234"
    }
  }
}`;
