/** Placas de conquista, da primeira à última meta de faturamento. */
export type Plaque = {
  roman: string;
  name: string;
  title: string;
  goalCents: number;
  goal: string;
  finish: string;
  size: string;
  img: string;
};

export const PLAQUES: Plaque[] = [
  { roman: 'I', name: 'Hermes', title: 'Mensageiro do comércio', goalCents: 1_000_000, goal: 'R$ 10 mil', finish: 'Moldura em bronze', size: '30 × 42 cm', img: '/img/placas/p1.webp' },
  { roman: 'II', name: 'Apolo', title: 'Senhor da luz', goalCents: 10_000_000, goal: 'R$ 100 mil', finish: 'Moldura em prata', size: '30 × 42 cm', img: '/img/placas/p2.webp' },
  { roman: 'III', name: 'Atena', title: 'Deusa da estratégia', goalCents: 50_000_000, goal: 'R$ 500 mil', finish: 'Moldura em ouro', size: '40 × 56 cm', img: '/img/placas/p3.webp' },
  { roman: 'IV', name: 'Poseidon', title: 'Senhor dos mares', goalCents: 100_000_000, goal: 'R$ 1 milhão', finish: 'Ônix e ouro', size: '40 × 56 cm', img: '/img/placas/p4.webp' },
  { roman: 'V', name: 'Hades', title: 'Guardião das riquezas', goalCents: 500_000_000, goal: 'R$ 5 milhões', finish: 'Obsidiana e ouro', size: '50 × 70 cm', img: '/img/placas/p5.webp' },
  { roman: 'VI', name: 'Zeus', title: 'Rei do Olimpo', goalCents: 1_000_000_000, goal: 'R$ 10 milhões', finish: 'Mármore e ouro', size: '50 × 70 cm', img: '/img/placas/p6.webp' },
];

/** A próxima placa de quem já faturou `paidCents`. Depois da última, continua nela. */
export const nextPlaque = (paidCents: number): number => {
  const next = PLAQUES.findIndex((p) => paidCents < p.goalCents);
  return next === -1 ? PLAQUES.length - 1 : next;
};
