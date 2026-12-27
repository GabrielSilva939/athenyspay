type Pixels = {
  fbq?: (...a: unknown[]) => void;
  gtag?: (...a: unknown[]) => void;
  ttq?: { track: (event: string, data: object) => void };
};

/**
 * Conta a compra nos pixels do lojista assim que o Pix cai: daqui o comprador pode voltar direto para a loja,
 * sem abrir a página do pedido. Os eventos são os mesmos de components/pixels.tsx.
 */
export function trackPurchase(orderId: string, amountCents: number) {
  const { fbq, gtag, ttq } = window as unknown as Pixels;
  const sale = { value: amountCents / 100, currency: 'BRL' };
  try {
    fbq?.('track', 'Purchase', sale, { eventID: orderId });
    gtag?.('event', 'purchase', { ...sale, transaction_id: orderId });
    ttq?.track('CompletePayment', { ...sale, content_id: orderId });
  } catch {
    /* pixel com defeito não atrapalha a compra */
  }
}
