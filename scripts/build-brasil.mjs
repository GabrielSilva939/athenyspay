/**
 * Gera src/components/checkout/film/brasil.json e src/lib/domain/municipios.json, usados no mapa da rota.
 * Só precisa rodar de novo para trocar os dados. Uso: node scripts/build-brasil.mjs <pasta com os arquivos>
 *
 * Arquivos de origem:
 * - Natural Earth (domínio público): ne_50m_admin_1_states_provinces, ne_50m_admin_0_countries e ne_10m_roads (.geojson),
 *   de github.com/nvkelso/natural-earth-vector
 * - Municípios (licença MIT, Kelvin S. do Prado): municipios.csv e estados.csv, de github.com/kelvins/municipios-brasileiros
 */
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8').replace(/^\uFEFF/, '');
const features = (f) => JSON.parse(read(f)).features;

/* Projeção de Mercator em unidades de 10 km, com 0,0 no meio do Brasil: x para leste e y para o sul. */
const R = 637.1;
const RAD = Math.PI / 180;
const south = (lat) => -R * Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2));
const project = ([lng, lat]) => [R * (lng + 54.2) * RAD, south(lat) - south(-14.6)];
const round = (n) => Math.round(n * 100) / 100;

const distance = (p, a, b) => {
  const [x, y] = [b[0] - a[0], b[1] - a[1]];
  const l = x * x + y * y;
  const k = l ? Math.min(1, Math.max(0, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / l)) : 0;
  return { k, d: Math.hypot(a[0] + x * k - p[0], a[1] + y * k - p[1]) };
};
/** Tira pontos que quase não mudam o desenho (Douglas-Peucker). */
function simplify(line, tol) {
  if (line.length < 3) return line;
  let [far, at] = [0, 0];
  for (let i = 1; i < line.length - 1; i++) {
    const { d } = distance(line[i], line[0], line[line.length - 1]);
    if (d > far) [far, at] = [d, i];
  }
  if (far <= tol) return [line[0], line[line.length - 1]];
  return [...simplify(line.slice(0, at + 1), tol).slice(0, -1), ...simplify(line.slice(at), tol)];
}
const ring = (r, tol) => {
  const p = r.map(project);
  const half = Math.floor(p.length / 2);
  // Um contorno fechado é simplificado em duas metades.
  return [...simplify(p.slice(0, half + 1), tol).slice(0, -1), ...simplify(p.slice(half), tol)].slice(0, -1);
};
const size = (r) => Math.abs(r.reduce((s, p, i) => s + p[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * p[1], 0) / 2);
const outer = (g, tol, min) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map((p) => ring(p[0], tol)).filter((r) => r.length > 2 && size(r) > min);
const flat = (line) => line.flatMap((p) => p.map(round));

const states = features('ne_50m_admin_1_states_provinces.geojson')
  .filter((f) => f.properties.adm0_a3 === 'BRA')
  .map((f) => ({ uf: f.properties.postal, rings: outer(f.geometry, 0.12, 0.6).map(flat) }));

const SOUTH_AMERICA = ['ARG', 'BOL', 'CHL', 'COL', 'ECU', 'GUY', 'PRY', 'PER', 'SUR', 'URY', 'VEN', 'FRA'];
const neighbors = features('ne_50m_admin_0_countries.geojson')
  .filter((f) => SOUTH_AMERICA.includes(f.properties.ADM0_A3))
  .flatMap((f) => outer(f.geometry, 0.5, 8))
  .filter((r) => r.some((p) => Math.abs(p[0]) < 420 && Math.abs(p[1]) < 480))
  .map(flat);

/* ---------- Rodovias ligadas em rede ---------- */
const lines = features('ne_10m_roads.geojson')
  .filter((f) => f.geometry)
  .flatMap((f) => (f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates).map((l) => ({ l, big: f.properties.type === 'Major Highway' || f.properties.scalerank <= 4 })))
  .filter(({ l }) => l.some(([x, y]) => x > -74.2 && x < -34.5 && y > -33.9 && y < 5.4))
  .map(({ l, big }) => ({ big, l: simplify(l.map(project), 0.18) }));
const segs = lines.flatMap(({ l, big }) => l.slice(1).map((b, i) => ({ a: l[i], b, big, cuts: [0, 1] })));
const CELL = 12;
const grid = new Map();
const crossing = (p, q) => {
  for (const [one, two] of [[p, q], [q, p]]) for (const end of [one.a, one.b]) {
    const c = distance(end, two.a, two.b);
    if (c.d < 0.35) two.cuts.push(c.k);
  }
  const [ux, uy, vx, vy] = [p.b[0] - p.a[0], p.b[1] - p.a[1], q.b[0] - q.a[0], q.b[1] - q.a[1]];
  const det = ux * vy - uy * vx;
  if (Math.abs(det) < 1e-9) return;
  const [wx, wy] = [q.a[0] - p.a[0], q.a[1] - p.a[1]];
  const s = (wx * vy - wy * vx) / det;
  const t = (wx * uy - wy * ux) / det;
  if (s > 0 && s < 1 && t > 0 && t < 1) {
    p.cuts.push(s);
    q.cuts.push(t);
  }
};
for (const s of segs) {
  const range = (i) => [Math.floor((Math.min(s.a[i], s.b[i]) - 0.4) / CELL), Math.floor((Math.max(s.a[i], s.b[i]) + 0.4) / CELL)];
  const [[x0, x1], [y0, y1]] = [range(0), range(1)];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const k = `${x},${y}`;
    const cell = grid.get(k) ?? [];
    for (const o of cell) crossing(s, o);
    cell.push(s);
    grid.set(k, cell);
  }
}
const nodes = [];
const near = new Map();
const node = (p) => {
  const [cx, cy] = p.map(Math.floor);
  for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) for (const i of near.get(`${x},${y}`) ?? []) if (Math.hypot(nodes[i][0] - p[0], nodes[i][1] - p[1]) < 0.4) return i;
  const i = nodes.push(p) - 1;
  near.set(`${cx},${cy}`, [...(near.get(`${cx},${cy}`) ?? []), i]);
  return i;
};
const edges = new Map();
for (const s of segs) {
  const at = [...s.cuts].sort((a, b) => a - b).map((k) => node([s.a[0] + (s.b[0] - s.a[0]) * k, s.a[1] + (s.b[1] - s.a[1]) * k]));
  for (let i = 1; i < at.length; i++) {
    const [a, b] = [Math.min(at[i - 1], at[i]), Math.max(at[i - 1], at[i])];
    if (a !== b) edges.set(`${a},${b}`, [a, b, s.big || edges.get(`${a},${b}`)?.[2] ? 1 : 0]);
  }
}
// Fica só a maior rede ligada: assim sempre existe caminho entre dois pontos.
const links = nodes.map(() => []);
for (const [a, b] of edges.values()) {
  links[a].push(b);
  links[b].push(a);
}
const group = nodes.map(() => -1);
const sizes = [];
nodes.forEach((_, i) => {
  if (group[i] >= 0) return;
  const open = [i];
  group[i] = sizes.length;
  let n = 0;
  while (open.length) {
    n++;
    for (const j of links[open.pop()]) if (group[j] < 0) {
      group[j] = sizes.length;
      open.push(j);
    }
  }
  sizes.push(n);
});
const main = sizes.indexOf(Math.max(...sizes));
const index = new Map();
nodes.forEach((_, i) => group[i] === main && index.set(i, index.size));
const roads = { nodes: flat([...index.keys()].map((i) => nodes[i])), edges: [...edges.values()].filter(([a]) => index.has(a)).flatMap(([a, b, big]) => [index.get(a), index.get(b), big]) };
console.log('redes', sizes.sort((a, b) => b - a).slice(0, 6), 'trechos', roads.edges.length / 3);

const csv = (f) => read(f).trim().split(/\r?\n/).slice(1).map((l) => l.split(','));
const ufs = new Map(csv('estados.csv').map((r) => [r[0], r[1]]));
const cities = {};
const capitals = [];
for (const [, name, lat, lng, capital, uf] of csv('municipios.csv')) {
  (cities[ufs.get(uf)] ??= []).push([name, Number(Number(lat).toFixed(3)), Number(Number(lng).toFixed(3))]);
  if (capital === '1') capitals.push([name, ...project([Number(lng), Number(lat)]).map(round)]);
}

const save = (f, v) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(v));
  console.log(f, Math.round(fs.statSync(f).size / 1024), 'KB');
};
save('src/components/checkout/film/brasil.json', { states, neighbors, roads, capitals });
save('src/lib/domain/municipios.json', cities);
