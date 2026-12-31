/** Topo do eixo em número redondo (1, 2, 4, 5 ou 10 vezes a potência de dez), sempre acima do maior valor. */
export function niceTop(cents: number): number {
  if (cents <= 0) return 10_000;
  const power = 10 ** Math.floor(Math.log10(cents));
  return ([1, 2, 4, 5, 10].find((m) => m * power >= cents) ?? 10) * power;
}

const n = (v: number) => Number(v.toFixed(3));

/** Curva suave que passa por todos os pontos sem inventar pico nem descer abaixo de zero (Fritsch-Carlson). */
export function smoothPath(points: [number, number][]): string {
  const slope = points.slice(1).map(([x, y], i) => (y - points[i][1]) / (x - points[i][0]));
  const tangent = points.map((_, i) => {
    const [a, b] = [slope[i - 1], slope[i]];
    if (a === undefined) return b;
    if (b === undefined) return a;
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return points
    .map(([x, y], i) => {
      if (i === 0) return `M${n(x)},${n(y)}`;
      const [px, py] = points[i - 1];
      const third = (x - px) / 3;
      return `C${n(px + third)},${n(py + tangent[i - 1] * third)} ${n(x - third)},${n(y - tangent[i] * third)} ${n(x)},${n(y)}`;
    })
    .join('');
}
