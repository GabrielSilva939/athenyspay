import data from './brasil.json';

/** Mapa do Brasil em unidades de 10 km: x para leste, z para o sul, 0,0 no meio do país. Gerado por scripts/build-brasil.mjs. */
export type Point = [number, number];

const R = 637.1;
const RAD = Math.PI / 180;
const south = (lat: number) => -R * Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2));
export const project = (lat: number, lng: number): Point => [R * (lng + 54.2) * RAD, south(lat) - south(-14.6)];

const pairs = (flat: number[]): Point[] => Array.from({ length: flat.length / 2 }, (_, i) => [flat[i * 2], flat[i * 2 + 1]]);
export const STATES = data.states.map((s) => ({ uf: s.uf, rings: s.rings.map(pairs) }));
export const NEIGHBORS = data.neighbors.map(pairs);
export const CAPITALS = data.capitals as [string, number, number][];
const NODES = pairs(data.roads.nodes);
const EDGES = data.roads.edges;

/** Trechos de rodovia, para desenhar no mapa. */
export const roads = (main: boolean): [Point, Point][] => {
  const out: [Point, Point][] = [];
  for (let i = 0; i < EDGES.length; i += 3) if (!!EDGES[i + 2] === main) out.push([NODES[EDGES[i]], NODES[EDGES[i + 1]]]);
  return out;
};

const far = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const closest = (p: Point) => NODES.reduce((best, n, i) => (far(n, p) < far(NODES[best], p) ? i : best), 0);

/** Caminho entre duas cidades pelas rodovias, de ponta a ponta. */
export function findRoute(from: Point, to: Point): Point[] {
  const [start, goal] = [closest(from), closest(to)];
  const links: [number, number][][] = NODES.map(() => []);
  for (let i = 0; i < EDGES.length; i += 3) {
    const [a, b, main] = [EDGES[i], EDGES[i + 1], EDGES[i + 2]];
    // O caminhão prefere as rodovias principais.
    const cost = far(NODES[a], NODES[b]) * (main ? 1 : 1.35);
    links[a].push([b, cost]);
    links[b].push([a, cost]);
  }
  const cost = NODES.map(() => Infinity);
  const back = NODES.map(() => -1);
  const guess = (i: number) => cost[i] + far(NODES[i], NODES[goal]);
  cost[start] = 0;
  const open = new Set([start]);
  while (open.size) {
    let at = -1;
    for (const i of open) if (at < 0 || guess(i) < guess(at)) at = i;
    if (at === goal) break;
    open.delete(at);
    for (const [next, c] of links[at]) {
      if (cost[at] + c >= cost[next]) continue;
      cost[next] = cost[at] + c;
      back[next] = at;
      open.add(next);
    }
  }
  const line: Point[] = [to];
  for (let i = goal; i !== -1; i = back[i]) line.push(NODES[i]);
  line.push(from);
  return line.reverse();
}
