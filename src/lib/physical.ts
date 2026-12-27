/**
 * Regras do produto físico usadas no painel, no checkout e no servidor (sem dependências de servidor).
 * O servidor sempre refaz as contas: aqui o comprador só vê o mesmo resultado antes de pagar.
 */

export type OptionValue = { label: string; photo: string | null };
export type ProductOption = { name: string; values: OptionValue[] };
export type Variant = { label: string; stock: number | null };
export type ShippingMethod = { id: string; name: string; cents: number; minDays: number | null; maxDays: number | null };
export type ShippingSetup = { methods: ShippingMethod[]; freeFromCents: number | null };

/** Tudo o que o checkout precisa saber sobre um produto físico. */
export type PhysicalOffer = {
  photos: string[];
  options: ProductOption[];
  variants: Variant[];
  shipping: ShippingSetup;
  stock: number | null;
};

export const PHYSICAL_LIMITS = { photos: 8, options: 2, values: 20, variants: 100, methods: 5, quantity: 10 } as const;

/** Nome da combinação, na ordem das opções: "Preto / M". */
export const variantLabel = (labels: string[]) => labels.join(' / ');

export function combinations(options: ProductOption[]): string[] {
  if (!options.length) return [];
  return options.reduce<string[][]>((acc, o) => acc.flatMap((c) => o.values.map((v) => [...c, v.label])), [[]]).map(variantLabel);
}

/** Quantas unidades dá para comprar agora. Estoque vazio não limita. */
export function maxQuantity(offer: Pick<PhysicalOffer, 'variants' | 'stock'>, variant: string | null): number {
  const v = variant === null ? undefined : offer.variants.find((x) => x.label === variant);
  return Math.max(0, Math.min(PHYSICAL_LIMITS.quantity, offer.stock ?? Infinity, v?.stock ?? Infinity));
}

export function isOfferSoldOut(offer: Pick<PhysicalOffer, 'variants' | 'stock'>): boolean {
  if (offer.stock !== null && offer.stock <= 0) return true;
  return offer.variants.length > 0 && offer.variants.every((v) => v.stock !== null && v.stock <= 0);
}

/**
 * Preço de cada opção de frete para este subtotal (produtos e ofertas, antes do cupom).
 * Ao passar do valor de frete grátis, a opção mais barata sai de graça.
 */
export function quoteShipping(setup: ShippingSetup, subtotalCents: number): ShippingMethod[] {
  if (setup.freeFromCents === null || subtotalCents < setup.freeFromCents) return setup.methods;
  const cheapest = setup.methods.reduce((a, b) => (b.cents < a.cents ? b : a), setup.methods[0]);
  return setup.methods.map((m) => (m === cheapest ? { ...m, cents: 0 } : m));
}

/** Prazo como o comprador lê: "3 a 5 dias úteis". */
export function deadlineLabel(m: Pick<ShippingMethod, 'minDays' | 'maxDays'>): string | null {
  const { minDays: a, maxDays: b } = m;
  if (a === null && b === null) return null;
  const last = b ?? a!;
  if (a === null || a === last) return `até ${last} ${last === 1 ? 'dia útil' : 'dias úteis'}`;
  return `${a} a ${last} dias úteis`;
}

/** Pix pronto para pagar dentro do checkout. */
export type PixOrder = { id: string; code: string; qr: string; expiresAt: string; amountCents: number };
