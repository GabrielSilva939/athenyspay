import { VectorTile, type VectorTileFeature } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';

/**
 * Ruas de verdade em volta de um endereço, a partir dos dados abertos do OpenStreetMap (blocos do OpenFreeMap),
 * e um caminho por essas ruas até a porta. Tudo em metros: x para leste, z para o sul, com o destino em 0,0.
 */
export type Point = [number, number];
export type Road = { kind: string; name: string; line: Point[]; oneway: number; level: number };
export type Area = { kind: 'green' | 'wood' | 'water' | 'sand'; rings: Point[][] };
export type Building = { rings: Point[][]; height: number };
export type Place = { roads: Road[]; areas: Area[]; streams: Point[][]; buildings: Building[]; route: Point[]; reach: number; /** A rua do comprador foi achada pelo nome. */ named: boolean };

const TILES = 'https://tiles.openfreemap.org/planet';
const Z = 14;
const EARTH = 40075016.686;
/** Raio carregado em volta do destino. */
const REACH = 1000;

/** Largura desenhada de cada tipo de rua, em metros. */
export const WIDTH: Record<string, number> = { motorway: 20, trunk: 18, primary: 16, secondary: 15, tertiary: 13, minor: 10.5, service: 5, path: 2 };

type Raw = { x: number; y: number }[];
type Tile = { x: number; y: number; layers: VectorTile['layers'] };

let source: Promise<string> | null = null;
const tileUrl = () =>
  (source ??= fetch(TILES, { signal: AbortSignal.timeout(8000) })
    .then((r) => r.json())
    .then((j: { tiles: string[] }) => j.tiles[0])
    .catch((e) => {
      source = null;
      throw e;
    }));

const mercator = (lat: number, lng: number): Point => {
  const f = (lat * Math.PI) / 180;
  return [(lng + 180) / 360, (1 - Math.asinh(Math.tan(f)) / Math.PI) / 2];
};

const loaded = new Map<string, Promise<Tile | null>>();
function tile(x: number, y: number) {
  const key = `${x}/${y}`;
  let t = loaded.get(key);
  if (!t) {
    t = tileUrl()
      .then((u) => fetch(u.replace('{z}', String(Z)).replace('{x}', String(x)).replace('{y}', String(y)), { signal: AbortSignal.timeout(12000) }))
      .then(async (r) => (r.ok ? { x, y, layers: new VectorTile(new PbfReader(new Uint8Array(await r.arrayBuffer()))).layers } : null));
    t.catch(() => loaded.delete(key));
    loaded.set(key, t);
  }
  return t;
}

/** Nome de rua sem acento, sem "Rua" e sem pontuação, para comparar o do CEP com o do mapa. */
const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/^\s*(rua|r|avenida|av|alameda|al|travessa|tv|praca|pca|rodovia|rod|estrada|est)\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();

function nearest(p: Point, a: Point, b: Point): { at: Point; d: number; k: number } {
  const [vx, vz] = [b[0] - a[0], b[1] - a[1]];
  const len = vx * vx + vz * vz;
  const k = len ? Math.min(1, Math.max(0, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vz) / len)) : 0;
  const at: Point = [a[0] + vx * k, a[1] + vz * k];
  return { at, d: Math.hypot(at[0] - p[0], at[1] - p[1]), k };
}

const area2 = (r: Point[]) => r.reduce((s, p, i) => s + p[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * p[1], 0);

/** Separa os contornos em polígonos: cada contorno de fora vem seguido dos seus furos. */
function polygons(rings: Point[][]): Point[][][] {
  const out: Point[][][] = [];
  let sign = 0;
  for (const r of rings) {
    const a = Math.sign(area2(r));
    if (!a) continue;
    sign ||= a;
    if (a === sign) out.push([r]);
    else out[out.length - 1]?.push(r);
  }
  return out;
}

async function read(center: Point, scale: number) {
  const n = 2 ** Z;
  const pad = REACH / scale;
  const [x0, x1] = [Math.floor((center[0] - pad) * n), Math.floor((center[0] + pad) * n)];
  const [y0, y1] = [Math.floor((center[1] - pad) * n), Math.floor((center[1] + pad) * n)];
  const jobs: Promise<Tile | null>[] = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push(tile(x, y));
  const tiles = (await Promise.all(jobs)).filter((t) => t !== null);
  const each = (layer: string, run: (f: VectorTileFeature, lines: () => Point[][], raw: () => Raw[], extent: number) => void) => {
    for (const t of tiles) {
      const l = t.layers[layer];
      if (!l) continue;
      for (let i = 0; i < l.length; i++) {
        const f = l.feature(i);
        const raw = () => f.loadGeometry() as Raw[];
        run(f, () => raw().map((r) => r.map((p): Point => [((t.x + p.x / f.extent) / n - center[0]) * scale, ((t.y + p.y / f.extent) / n - center[1]) * scale])), raw, f.extent);
      }
    }
  };
  return each;
}

/** Procura a rua do comprador perto do ponto do CEP, que costuma marcar só o meio da região. */
function findStreet(each: Awaited<ReturnType<typeof read>>, street: string): Point | null {
  const want = plain(street);
  if (!want) return null;
  let best: { at: Point; d: number } | null = null;
  each('transportation_name', (f, lines) => {
    if (plain(String(f.properties.name ?? '')) !== want) return;
    for (const l of lines()) for (let i = 1; i < l.length; i++) {
      const c = nearest([0, 0], l[i - 1], l[i]);
      if (c.d < REACH && (!best || c.d < best.d)) best = c;
    }
  });
  return (best as { at: Point } | null)?.at ?? null;
}

export async function loadPlace(lat: number, lng: number, street: string): Promise<Place | null> {
  const scale = EARTH * Math.cos((lat * Math.PI) / 180);
  let center = mercator(lat, lng);
  let each = await read(center, scale);
  const found = findStreet(each, street);
  if (found) {
    center = [center[0] + found[0] / scale, center[1] + found[1] / scale];
    each = await read(center, scale);
  }

  const roads: Road[] = [];
  each('transportation', (f, lines) => {
    if (f.type !== 2) return;
    const p = f.properties;
    const kind = String(p.class).replace(/_construction$/, '');
    if (!(kind in WIDTH) && kind !== 'track') return;
    for (const line of lines()) if (line.length > 1) roads.push({ kind: kind in WIDTH ? kind : 'path', name: '', line, oneway: Number(p.oneway ?? 0), level: p.brunnel === 'bridge' ? 1 : p.brunnel === 'tunnel' ? -1 : 0 });
  });
  const names: Road[] = [];
  each('transportation_name', (f, lines) => {
    const name = String(f.properties['name:pt'] ?? f.properties.name ?? '');
    if (name && f.type === 2) for (const line of lines()) names.push({ kind: String(f.properties.class), name, line, oneway: 0, level: 0 });
  });
  const route = findRoute(roads.filter((r) => r.kind !== 'path' && r.level === 0));
  if (!route) return null;

  const areas: Area[] = [];
  const addArea = (f: VectorTileFeature, kind: Area['kind'], lines: () => Point[][]) => {
    if (f.type === 3) for (const rings of polygons(lines())) areas.push({ kind, rings });
  };
  each('landuse', (f, lines) => {
    if (['cemetery', 'pitch', 'stadium', 'playground', 'zoo'].includes(String(f.properties.class))) addArea(f, 'green', lines);
  });
  each('park', (f, lines) => addArea(f, 'green', lines));
  each('landcover', (f, lines) => {
    const k = String(f.properties.class);
    addArea(f, k === 'wood' ? 'wood' : k === 'sand' ? 'sand' : 'green', lines);
  });
  each('water', (f, lines) => addArea(f, 'water', lines));
  const streams: Point[][] = [];
  each('waterway', (f, lines) => {
    if (f.properties.brunnel !== 'tunnel') streams.push(...lines());
  });

  const buildings: Building[] = [];
  each('building', (f, lines, raw, extent) => {
    if (f.properties.hide_3d) return;
    const r = raw()[0];
    if (!r?.length) return;
    // Cada prédio da borda aparece em dois blocos: fica só no bloco onde está o centro dele.
    const [cx, cy] = [r.reduce((s, p) => s + p.x, 0) / r.length, r.reduce((s, p) => s + p.y, 0) / r.length];
    if (cx < 0 || cy < 0 || cx >= extent || cy >= extent) return;
    for (const rings of polygons(lines())) buildings.push({ rings, height: Number(f.properties.render_height ?? 6) || 6 });
  });
  return { roads: [...roads, ...names], areas, streams, buildings, route, reach: REACH, named: !!found };
}

/* ---------- Caminho pelas ruas ---------- */

/** Quanto cada tipo de rua "pesa": o caminhão prefere as ruas maiores. */
const COST: Record<string, number> = { motorway: 0.8, trunk: 0.8, primary: 0.75, secondary: 0.8, tertiary: 0.9, minor: 1.1, service: 4 };
/** Tamanho da rota mostrada no filme. */
const TRIP = 430;

/** Caminho até 0,0 por ruas ligadas entre si. As ruas do mapa vêm soltas: aqui elas são cortadas em cada cruzamento. */
export function findRoute(roads: { kind: string; line: Point[]; oneway: number }[]): Point[] | null {
  type Seg = { a: Point; b: Point; kind: string; oneway: number; cuts: number[] };
  const segs: Seg[] = [];
  for (const r of roads) for (let i = 1; i < r.line.length; i++) {
    const [a, b] = [r.line[i - 1], r.line[i]];
    if (Math.min(Math.hypot(...a), Math.hypot(...b)) < 900 && (a[0] !== b[0] || a[1] !== b[1])) segs.push({ a, b, kind: r.kind, oneway: r.oneway, cuts: [0, 1] });
  }
  if (!segs.length) return null;

  // O destino entra como um corte na rua mais próxima.
  let home = { s: segs[0], ...nearest([0, 0], segs[0].a, segs[0].b) };
  for (const s of segs) {
    const c = nearest([0, 0], s.a, s.b);
    if (c.d < home.d - (s.kind === 'service' ? -8 : 0)) home = { s, ...c };
  }
  if (home.d > 250) return null;
  home.s.cuts.push(home.k);

  const CELL = 60;
  const grid = new Map<string, Seg[]>();
  for (const s of segs) {
    const [x0, x1] = [Math.min(s.a[0], s.b[0]) - 2, Math.max(s.a[0], s.b[0]) + 2].map((v) => Math.floor(v / CELL));
    const [z0, z1] = [Math.min(s.a[1], s.b[1]) - 2, Math.max(s.a[1], s.b[1]) + 2].map((v) => Math.floor(v / CELL));
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
      const k = `${x},${z}`;
      const cell = grid.get(k);
      if (!cell) grid.set(k, [s]);
      else {
        for (const o of cell) cross(s, o);
        cell.push(s);
      }
    }
  }
  function cross(p: Seg, q: Seg) {
    // Ponta de uma rua encostada em outra.
    for (const [one, two] of [[p, q], [q, p]]) for (const end of [one.a, one.b]) {
      const c = nearest(end, two.a, two.b);
      if (c.d < 1.6) two.cuts.push(c.k);
    }
    const [ux, uz, vx, vz] = [p.b[0] - p.a[0], p.b[1] - p.a[1], q.b[0] - q.a[0], q.b[1] - q.a[1]];
    const det = ux * vz - uz * vx;
    if (Math.abs(det) < 1e-6) return;
    const [wx, wz] = [q.a[0] - p.a[0], q.a[1] - p.a[1]];
    const s = (wx * vz - wz * vx) / det;
    const t = (wx * uz - wz * ux) / det;
    if (s > 0 && s < 1 && t > 0 && t < 1) {
      p.cuts.push(s);
      q.cuts.push(t);
    }
  }

  const nodes: { p: Point; next: { to: number; d: number; cost: number; major: boolean }[] }[] = [];
  const near = new Map<string, number[]>();
  const node = (p: Point) => {
    const [cx, cz] = [Math.floor(p[0] / 3), Math.floor(p[1] / 3)];
    for (let x = cx - 1; x <= cx + 1; x++) for (let z = cz - 1; z <= cz + 1; z++) for (const i of near.get(`${x},${z}`) ?? []) if (Math.hypot(nodes[i].p[0] - p[0], nodes[i].p[1] - p[1]) < 1.8) return i;
    const i = nodes.push({ p, next: [] }) - 1;
    const k = `${cx},${cz}`;
    near.set(k, [...(near.get(k) ?? []), i]);
    return i;
  };
  const goal = node(home.at);
  for (const s of segs) {
    const cuts = [...s.cuts].sort((a, b) => a - b).map((k) => node([s.a[0] + (s.b[0] - s.a[0]) * k, s.a[1] + (s.b[1] - s.a[1]) * k]));
    for (let i = 1; i < cuts.length; i++) {
      const [a, b] = [cuts[i - 1], cuts[i]];
      if (a === b) continue;
      const d = Math.hypot(nodes[a].p[0] - nodes[b].p[0], nodes[a].p[1] - nodes[b].p[1]);
      const major = ['trunk', 'primary', 'secondary', 'tertiary'].includes(s.kind);
      const cost = d * COST[s.kind];
      // A busca sai da casa para trás; contramão custa muito.
      nodes[b].next.push({ to: a, d, major, cost: s.oneway === -1 ? cost * 9 : cost });
      nodes[a].next.push({ to: b, d, major, cost: s.oneway === 1 ? cost * 9 : cost });
    }
  }

  const best = nodes.map(() => ({ cost: Infinity, from: -1, d: 0, major: false }));
  best[goal].cost = 0;
  const open = [goal];
  while (open.length) {
    let i = 0;
    for (let k = 1; k < open.length; k++) if (best[open[k]].cost < best[open[i]].cost) i = k;
    const at = open.splice(i, 1)[0];
    if (best[at].d > TRIP * 1.6) continue;
    for (const e of nodes[at].next) {
      const cost = best[at].cost + e.cost;
      if (cost >= best[e.to].cost) continue;
      best[e.to] = { cost, from: at, d: best[at].d + e.d, major: e.major };
      open.push(e.to);
    }
  }
  const walk = (from: number) => {
    const line: Point[] = [];
    for (let i = from; i !== -1; i = best[i].from) line.push(nodes[i].p);
    return line;
  };
  // Começa em um ponto distante, de preferência numa avenida e com uma ou duas curvas no caminho.
  let start = -1;
  let score = -Infinity;
  best.forEach((b, i) => {
    if (!Number.isFinite(b.cost) || i === goal) return;
    const line = walk(i);
    let turns = 0;
    for (let k = 2; k < line.length; k++) {
      const h = (j: number) => Math.atan2(line[j][1] - line[j - 1][1], line[j][0] - line[j - 1][0]);
      const turn = Math.abs(Math.atan2(Math.sin(h(k) - h(k - 1)), Math.cos(h(k) - h(k - 1))));
      if (turn > 0.7) turns++;
      if (turn > 2.4) turns += 6;
    }
    const away = Math.hypot(nodes[i].p[0] - nodes[goal].p[0], nodes[i].p[1] - nodes[goal].p[1]);
    const s = -Math.abs(b.d - TRIP) * 1.5 + away * 0.6 + (b.major ? 90 : 0) - Math.abs(turns - 1.5) * 70;
    if (s > score) [score, start] = [s, i];
  });
  if (start < 0 || best[start].d < 90) return null;
  return walk(start);
}
