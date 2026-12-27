/**
 * Regras do produto físico usadas no painel, no checkout e no servidor (sem dependências de servidor).
 * O servidor sempre refaz as contas: aqui o comprador só vê o mesmo resultado antes de pagar.
 */

export type OptionValue = { label: string; photo: string | null };
export type ProductOption = { name: string; values: OptionValue[] };
export type Variant = { label: string; stock: number | null };
export type ShippingMethod = { id: string; name: string; cents: number; minDays: number | null; maxDays: number | null };
export type ShippingOrigin = { city: string; uf: string };
export type ShippingSetup = { methods: ShippingMethod[]; freeFromCents: number | null; origin: ShippingOrigin | null };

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

/** Escolha que já vem da loja no endereço do checkout, como `?cor=preto&tamanho=m&qtd=2`. */
export type OrderChoice = { values: (string | null)[]; quantity: number | null };

const slug = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function choiceFromLink(options: ProductOption[], query: Record<string, string | string[] | undefined>): OrderChoice {
  const params = new Map(Object.entries(query).map(([k, v]) => [slug(k), ((Array.isArray(v) ? v[0] : v) ?? '').trim()]));
  const n = Number(params.get('qtd') ?? params.get('quantidade') ?? '');
  return {
    // Opção com um valor só não depende do endereço.
    values: options.map((o) => {
      if (o.values.length === 1) return o.values[0].label;
      const asked = params.get(slug(o.name)) ?? '';
      return (o.values.find((v) => v.label === asked) ?? o.values.find((v) => slug(v.label) === slug(asked)))?.label ?? null;
    }),
    quantity: Number.isInteger(n) && n >= 1 ? Math.min(n, PHYSICAL_LIMITS.quantity) : null,
  };
}

/** Parte do endereço que leva uma variação pronta para o checkout. */
export function variantQuery(options: ProductOption[], label: string): string {
  const values = label.split(' / ');
  return `?${options
    .map((o, i) => {
      const short = slug(values[i]);
      // "P" e "P+" ficariam iguais no formato curto: nesse caso vai o nome exato.
      const clear = short && o.values.filter((v) => slug(v.label) === short).length === 1;
      return `${slug(o.name)}=${clear ? short : encodeURIComponent(values[i])}`;
    })
    .join('&')}`;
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

export type City = { city: string; uf: string; lat: number; lng: number };
/** De onde sai e para onde vai um pedido. Cidade não achada na lista fica vazia, e o checkout não mostra o mapa. */
export type OrderRoute = { from: City | null; to: City | null; delivery: string | null };

/** Pix pronto para pagar dentro do checkout. */
export type PixOrder = { id: string; code: string; qr: string; expiresAt: string; amountCents: number; route: OrderRoute };
