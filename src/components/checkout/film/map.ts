import * as THREE from 'three';
import { WIDTH, type Area, type Building, type Place, type Point, type Road } from './geo';
import { clamp, drawn, fitText, ramp, seeded } from './tools';
import { buildTruck, forgetWhite, type Label } from './truck';
import { forgetGlow } from './world';

/**
 * Filme do pagamento aprovado: o bairro do comprador em maquete, feito com as ruas de verdade,
 * a linha da rota correndo até o CEP e o caminhão da loja no começo do caminho. O caminhão não chega:
 * a entrega ainda leva dias. Como no outro filme, tudo sai do tempo `t`.
 */

/** Os mesmos tempos estão em arrival-film.tsx. */
export const APPROVED_UNTIL = 1.9;
/** A linha sai do caminhão e chega ao CEP entre estes dois momentos. */
const LINE_FROM = 2.7;
const LINE_TO = 5.3;
export const MAP_END = 9;

const TRUCK = 2.7;
const PAPER = '#e4d6c2';
/** Céu claro do fim de tarde, para onde o bairro some ao longe. */
const AIR = '#f0dcc4';
const COLORS: Record<Area['kind'], string> = { green: '#b9c795', wood: '#a3b883', water: '#8fb6c6', sand: '#e6d3ab' };

export type MapInput = Label & { photo: HTMLCanvasElement | null; initial: string; spot: Place };
export type MapFilm = {
  canvas: HTMLCanvasElement;
  resize: (w: number, h: number) => void;
  warm: () => Promise<void>;
  render: (t: number) => void;
  lighter: () => void;
  dispose: () => void;
};

/* ---------- Caminho com curvas suaves ---------- */

function smoothTrack(route: Point[]) {
  const step = 2;
  const even = (line: Point[]) => {
    const out: Point[] = [line[0]];
    let left = step;
    for (let i = 1; i < line.length; i++) {
      let [x, z] = line[i - 1];
      let d = Math.hypot(line[i][0] - x, line[i][1] - z);
      while (d >= left) {
        x += ((line[i][0] - x) * left) / d;
        z += ((line[i][1] - z) * left) / d;
        out.push([x, z]);
        d = Math.hypot(line[i][0] - x, line[i][1] - z);
        left = step;
      }
      left -= d;
    }
    out.push(line[line.length - 1]);
    return out;
  };
  const blur = (line: Point[], r: number) =>
    line.map((_, i): Point => {
      const n = Math.min(r, i, line.length - 1 - i);
      let [x, z, w] = [0, 0, 0];
      for (let k = -n; k <= n; k++) {
        const g = 1 - Math.abs(k) / (n + 1);
        x += line[i + k][0] * g;
        z += line[i + k][1] * g;
        w += g;
      }
      return [x / w, z / w];
    });
  const line = even(blur(even(route), 5));
  // A câmera segue uma versão bem mais lisa do caminho, para não chicotear nas esquinas.
  const calm = blur(blur(line, 32), 32);
  const length = (line.length - 1) * step;
  const pick = (l: Point[], d: number): Point => {
    const f = clamp(d / step, 0, l.length - 1.001);
    const i = Math.floor(f);
    return [l[i][0] + (l[i + 1][0] - l[i][0]) * (f - i), l[i][1] + (l[i + 1][1] - l[i][1]) * (f - i)];
  };
  return { line, length, at: (d: number) => pick(line, d), eye: (d: number) => pick(calm, d) };
}

/* ---------- Mapa pintado ---------- */

function paintMap(place: Place, center: Point, side: number, px: number, up: Point, detail: boolean) {
  const t = drawn(px, px, (g) => {
    const k = px / side;
    g.fillStyle = PAPER;
    g.fillRect(0, 0, px, px);
    g.setTransform(k, 0, 0, k, px / 2 - center[0] * k, px / 2 - center[1] * k);
    const trace = (line: Point[]) => line.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p)));
    for (const kind of ['sand', 'green', 'wood', 'water'] as const) {
      g.fillStyle = COLORS[kind];
      for (const a of place.areas) if (a.kind === kind) {
        g.beginPath();
        a.rings.forEach((r) => {
          trace(r);
          g.closePath();
        });
        g.fill('evenodd');
      }
    }
    g.lineJoin = g.lineCap = 'round';
    g.strokeStyle = COLORS.water;
    g.lineWidth = 5;
    g.beginPath();
    place.streams.forEach(trace);
    g.stroke();

    const order = ['path', 'service', 'minor', 'tertiary', 'secondary', 'primary', 'trunk', 'motorway'];
    const real = place.roads.filter((r) => !r.name && r.level >= 0);
    const stroke = (kind: string, color: string, extra: number) => {
      g.strokeStyle = color;
      g.lineWidth = WIDTH[kind] + extra;
      g.beginPath();
      for (const r of real) if (r.kind === kind) trace(r.line);
      g.stroke();
    };
    if (detail) {
      g.setLineDash([3, 4]);
      stroke('path', '#cdbda5', -0.6);
      g.setLineDash([]);
    }
    for (const kind of order.slice(1)) stroke(kind, '#c9b79d', 2.4);
    for (const kind of order.slice(1)) stroke(kind, ['primary', 'trunk', 'motorway'].includes(kind) ? '#fff3d8' : '#fbf5ea', 0);
    if (!detail) return;

    /* Nomes das ruas, virados para quem olha de trás do caminhão */
    const taken: [Point, number, string][] = [];
    g.fillStyle = '#7d6d58';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const r of place.roads) {
      if (!r.name || r.line.length < 2 || r.kind === 'path') continue;
      const size = Math.min(8.5, (WIDTH[r.kind] ?? 9) * 0.7);
      g.font = `600 ${size}px Inter, system-ui, sans-serif`;
      const w = g.measureText(r.name).width;
      for (let i = 1; i < r.line.length; i++) {
        const [a, b] = [r.line[i - 1], r.line[i]];
        const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let at = w / 2 + 14; at + w / 2 + 14 < d; at += w + 130) {
          const p: Point = [a[0] + ((b[0] - a[0]) * at) / d, a[1] + ((b[1] - a[1]) * at) / d];
          if (taken.some(([q, l, n]) => Math.hypot(q[0] - p[0], q[1] - p[1]) < (n === r.name ? 150 : (l + w) / 2 + 6))) continue;
          taken.push([p, w, r.name]);
          let turn = Math.atan2(b[1] - a[1], b[0] - a[0]);
          // O alto da letra aponta para longe da câmera.
          if (Math.sin(turn) * up[0] - Math.cos(turn) * up[1] < 0) turn += Math.PI;
          g.save();
          g.translate(...p);
          g.rotate(turn);
          g.fillText(r.name, 0, 0);
          g.restore();
        }
      }
    }
  });
  t.anisotropy = 16;
  return t;
}

/* ---------- Prédios em um objeto só ---------- */

function buildBlocks(buildings: Building[], near: (p: Point) => number) {
  const pos: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  const uv: number[] = [];
  const rnd = seeded(21);
  const c = new THREE.Color();
  const push = (p: number[], n: number[], tint: THREE.Color, u = 0.01, v = 0.01) => {
    uv.push(u, v);
    pos.push(...p);
    normal.push(...n);
    color.push(tint.r, tint.g, tint.b);
  };
  for (const b of buildings) {
    const outer = b.rings[0];
    const mid: Point = [outer.reduce((s, p) => s + p[0], 0) / outer.length, outer.reduce((s, p) => s + p[1], 0) / outer.length];
    if (near(mid) > 560) continue;
    // Prédio alto fica proporcionalmente menor, para não esconder o caminhão.
    const h = 3.5 + 2.1 * Math.sqrt(Math.max(0, b.height - 2));
    const tone = rnd();
    const roof = c.clone().set('#f7efe3').lerp(new THREE.Color('#d9c8b6'), tone);
    const wall = c.clone().set('#f2e8db').lerp(new THREE.Color('#d3bfae'), rnd());
    // Embaixo mais escuro: dá peso ao prédio, como sombra de contato.
    const foot = wall.clone().multiplyScalar(0.66);
    let along = Math.floor(rnd() * 8);
    const loops = b.rings.map((r) => {
      const last = r[r.length - 1];
      const open = r[0][0] === last[0] && r[0][1] === last[1] ? r.slice(0, -1) : r;
      return open.map((p) => new THREE.Vector2(...p));
    });
    if (loops[0].length < 3) continue;
    loops.forEach((loop, i) => {
      if (THREE.ShapeUtils.isClockWise(loop) !== (i > 0)) loop.reverse();
      loop.forEach((p, k) => {
        const q = loop[(k + 1) % loop.length];
        const d = Math.hypot(q.x - p.x, q.y - p.y) || 1;
        const n = [(q.y - p.y) / d, 0, -(q.x - p.x) / d];
        const [a0, b0, a1, b1] = [[p.x, 0, p.y], [q.x, 0, q.y], [p.x, h, p.y], [q.x, h, q.y]];
        // Uma janela a cada 3,4 m, sempre inteira na parede.
        const cells = Math.max(1, Math.round(d / 3.4));
        const rows = Math.max(1, Math.round(h / 3.1));
        for (const v of [a0, a1, b0, b0, a1, b1]) push(v, n, v[1] ? wall : foot, (along + (v[0] === q.x && v[2] === q.y ? cells : 0)) / 8, (v[1] ? rows : 0) / 8);
        along += cells;
      });
    });
    const flat = loops.flat();
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(loops[0], loops.slice(1))) for (const v of [i, k, j]) push([flat[v].x, h, flat[v].y], [0, 1, 0], roof);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const windows = drawn(512, 512, (g) => {
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const lit = rnd();
      g.fillStyle = lit > 0.9 ? '#ffd58a' : lit > 0.45 ? '#8d8792' : '#a9a1a6';
      g.fillRect(x * 64 + 14, y * 64 + 14, 36, 34);
    }
  });
  windows.wrapS = windows.wrapT = THREE.RepeatWrapping;
  const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: windows, vertexColors: true, side: THREE.DoubleSide }));
  m.castShadow = m.receiveShadow = true;
  return m;
}

/* ---------- Árvores ---------- */

function inside(p: Point, ring: Point[]) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = [ring[i], ring[j]];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
}

function buildTrees(place: Place, near: (p: Point) => number) {
  const rnd = seeded(5);
  const spots: Point[] = [];
  const blocked = (p: Point) => place.buildings.some((b) => Math.abs(b.rings[0][0][0] - p[0]) < 90 && Math.abs(b.rings[0][0][1] - p[1]) < 90 && inside(p, b.rings[0]));
  for (const a of place.areas) {
    if (a.kind !== 'green' && a.kind !== 'wood') continue;
    const xs = a.rings[0].map((p) => p[0]);
    const zs = a.rings[0].map((p) => p[1]);
    const gap = a.kind === 'wood' ? 11 : 19;
    const lo = (v: number[]) => Math.max(-900, Math.min(...v));
    const hi = (v: number[]) => Math.min(900, Math.max(...v));
    for (let x = lo(xs); x < hi(xs); x += gap) for (let z = lo(zs); z < hi(zs); z += gap) {
      const p: Point = [x + rnd() * gap, z + rnd() * gap];
      if (spots.length < 1400 && near(p) < 380 && inside(p, a.rings[0])) spots.push(p);
    }
  }
  // Árvores de calçada nas ruas de bairro.
  for (const r of place.roads) {
    if (r.name || !['minor', 'tertiary', 'secondary'].includes(r.kind)) continue;
    for (let i = 1; i < r.line.length; i++) {
      const [a, b] = [r.line[i - 1], r.line[i]];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let at = 12 + rnd() * 12; at < d - 12; at += 13 + rnd() * 17) {
        const s = (rnd() > 0.5 ? 1 : -1) * (WIDTH[r.kind] / 2 + 2.6);
        const p: Point = [a[0] + ((b[0] - a[0]) * at) / d - ((b[1] - a[1]) / d) * s, a[1] + ((b[1] - a[1]) * at) / d + ((b[0] - a[0]) / d) * s];
        if (spots.length < 2600 && near(p) < 340 && !blocked(p)) spots.push(p);
      }
    }
  }
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const m = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial(), spots.length);
  const at = new THREE.Matrix4();
  const tint = new THREE.Color();
  spots.forEach((p, i) => {
    const s = 2.1 + rnd() * 1.7;
    m.setMatrixAt(i, at.makeScale(s, s * 1.15, s).setPosition(p[0], s * 1.05, p[1]));
    m.setColorAt(i, tint.setHSL(0.2 + rnd() * 0.07, 0.3 + rnd() * 0.12, 0.42 + rnd() * 0.12));
  });
  m.castShadow = m.receiveShadow = true;
  m.frustumCulled = false;
  return m;
}

/* ---------- Linha do caminho e alfinete ---------- */

function ribbon(line: Point[], width: number, y: number) {
  const pos: number[] = [];
  const index: number[] = [];
  line.forEach((p, i) => {
    const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [nx, nz] = [(-(b[1] - a[1]) / d) * (width / 2), ((b[0] - a[0]) / d) * (width / 2)];
    pos.push(p[0] - nx, y, p[1] - nz, p[0] + nx, y, p[1] + nz);
    if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(index);
  return geo;
}

function buildPin(input: MapInput) {
  const map = drawn(384, 480, (g) => {
    const c = 192;
    g.shadowColor = 'rgba(40,26,8,.35)';
    g.shadowBlur = 20;
    g.shadowOffsetY = 8;
    g.fillStyle = input.accent;
    g.beginPath();
    g.arc(c, 182, 152, Math.PI * 0.8, Math.PI * 0.2);
    g.quadraticCurveTo(c + 70, 340, c, 452);
    g.quadraticCurveTo(c - 70, 340, c + 152 * Math.cos(Math.PI * 0.8), 182 + 152 * Math.sin(Math.PI * 0.8));
    g.fill();
    g.shadowColor = 'transparent';
    g.save();
    g.beginPath();
    g.arc(c, 182, 128, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 384, 480);
    if (input.photo) g.drawImage(input.photo, c - 128, 54, 256, 256);
    else {
      g.fillStyle = '#17171a';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = '700 130px Inter, system-ui, sans-serif';
      g.fillText(input.initial, c, 190);
    }
    g.restore();
  });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, toneMapped: false, fog: false, transparent: true }));
  s.center.set(0.5, 28 / 480);
  s.renderOrder = 10;
  return s;
}

/* ---------- Filme ---------- */

/** Solta a tela entre uma parte e outra: o mapa é montado enquanto o comprador copia o Pix. */
const breathe = () => new Promise((r) => setTimeout(r, 16));

export async function createMapFilm(input: MapInput): Promise<MapFilm | null> {
  const canvas = document.createElement('canvas');
  let renderer: THREE.WebGLRenderer;
  try {
    const attrs: WebGLContextAttributes = { antialias: true, alpha: false, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true };
    const gl = canvas.getContext('webgl2', attrs);
    if (!gl) return null;
    renderer = new THREE.WebGLRenderer({ canvas, context: gl });
  } catch {
    return null;
  }
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const place = input.spot;
  const track = smoothTrack(place.route);
  const near = (p: Point) => {
    let d = Infinity;
    for (let i = 0; i < track.line.length; i += 12) d = Math.min(d, Math.hypot(track.line[i][0] - p[0], track.line[i][1] - p[1]));
    return d;
  };
  const from = track.line[0];
  const away = Math.hypot(...from) || 1;
  const forward: Point = [-from[0] / away, -from[1] / away];
  const small = Math.min(window.innerWidth, window.innerHeight) < 700;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(AIR);
  scene.fog = new THREE.Fog(AIR, 300, 900);
  const cam = new THREE.PerspectiveCamera(36, 1, 3, 4000);

  /* Chão: uma folha grande com o bairro todo e outra, nítida e com os nomes, em volta do caminho */
  const ground = (side: number, center: Point, px: number, detail: boolean, y: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(side, side).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: paintMap(place, center, side, px, forward, detail) }));
    m.position.set(center[0], y, center[1]);
    m.receiveShadow = true;
    scene.add(m);
    return m;
  };
  const bounds = new THREE.Box2().setFromPoints(track.line.map((p) => new THREE.Vector2(...p)));
  const mid = bounds.getCenter(new THREE.Vector2());
  const inner = Math.min(1100, Math.max(bounds.max.x - bounds.min.x, bounds.max.y - bounds.min.y) + 420);
  await breathe();
  ground(place.reach * 2, [0, 0], 2048, false, -0.6);
  await breathe();
  ground(inner, [mid.x, mid.y], Math.min(small ? 3072 : 4096, renderer.capabilities.maxTextureSize), true, 0);
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2).translate(0, -1.5, 0), new THREE.MeshLambertMaterial({ color: PAPER })));

  await breathe();
  const blocks = buildBlocks(place.buildings, near);
  await breathe();
  const trees = buildTrees(place, near);
  scene.add(blocks, trees);

  /* Caminho: contorno claro e linha na cor da loja */
  // Do alto a linha é bem mais larga, para o caminho inteiro ser lido como em um mapa.
  const lineGeo = [ribbon(track.line, 7.2, 0.25), ribbon(track.line, 4.6, 0.4), ribbon(track.line, 19, 0.5), ribbon(track.line, 12.5, 0.65)];
  const lines = lineGeo.map((geo, i) => new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: i % 2 ? input.accent : '#ffffff', side: THREE.DoubleSide, toneMapped: false, transparent: i > 1, depthWrite: i < 2 })));
  scene.add(...lines);

  await breathe();
  const { truck, body, wheels, tails, red, lamps, beams } = buildTruck(input);
  truck.scale.setScalar(TRUCK);
  tails.forEach((s) => (s.visible = false));
  lamps.forEach((s) => (s.visible = false));
  beams.forEach((b) => (b.visible = false));
  red.emissiveIntensity = 0.7;
  /* Visto de cima, o que aparece é o teto: ele leva o nome da loja, e a pintura clareia para não virar um borrão */
  const roof = drawn(1024, 464, (g) => {
    g.fillStyle = '#4a4850';
    g.fillRect(0, 0, 1024, 464);
    g.fillStyle = input.accent;
    g.fillRect(0, 110, 1024, 244);
    g.fillStyle = input.onAccent;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    fitText(g, input.brand, 512, 238, 880, 150);
  });
  const top = new THREE.Mesh(new THREE.PlaneGeometry(5.3, 2.44).rotateX(-Math.PI / 2).rotateY(Math.PI / 2), new THREE.MeshLambertMaterial({ map: roof }));
  top.position.set(0, 3.56, -2.65);
  body.add(top);
  body.traverse((o) => {
    for (const m of [(o as THREE.Mesh).material].flat()) if (m instanceof THREE.MeshStandardMaterial && m.color.getHexString() === '1b1b20') m.color.set('#4a4850');
  });
  scene.add(truck);

  const pin = buildPin(input);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: input.accent, transparent: true, depthWrite: false }));
  const ring2 = new THREE.Mesh(ring.geometry, ring.material.clone());
  ring.position.y = ring2.position.y = 0.8;
  scene.add(pin, ring, ring2);

  const sun = new THREE.DirectionalLight('#ffd3a0', 4.3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.35;
  sun.shadow.radius = 4;
  // O sol fica de lado para o caminho: as sombras desenham os prédios sem escurecer a rua.
  const side = new THREE.Vector3(-forward[1] * 0.8 - forward[0] * 0.35, 0.72, forward[0] * 0.8 - forward[1] * 0.35).normalize();
  scene.add(sun, sun.target, new THREE.HemisphereLight('#cfc8e6', '#c9a27c', 2.1));

  const heading = (at: (d: number) => Point, d: number, reach: number) => {
    const [a, b] = [at(d - reach), at(d + reach)];
    return Math.atan2(b[0] - a[0], b[1] - a[1]);
  };

  let size: [number, number] = [2, 2];
  let light = false;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);

  function resize(w: number, h: number) {
    size = [w, h];
    renderer.setPixelRatio(Math.min(light ? 1.25 : ratio, Math.sqrt((light ? 1.1e6 : 2.8e6) / (w * h))));
    renderer.setSize(w, h, false);
    cam.aspect = w / h;
    cam.fov = w < h ? 46 : 34;
    // A cena sobe um pouco, para o texto de baixo ficar livre.
    cam.setViewOffset(w, h, 0, h * (w < h ? 0.09 : 0.07), w, h);
    cam.updateProjectionMatrix();
    frameOverview();
  }

  /* Plano final: do alto, com o caminhão embaixo e o CEP em cima, os dois sempre dentro da tela */
  const overview = { angle: Math.atan2(forward[0], forward[1]) - 0.42, pitch: 0.86, D: 600 };
  function frameOverview() {
    const [a, b] = [new THREE.Vector3(from[0], 0, from[1]), new THREE.Vector3(0, 0, 0)];
    for (overview.D = 260; overview.D < 2200; overview.D += 20) {
      aim(mid.x, mid.y, overview.angle, overview.pitch, overview.D);
      const [p, q] = [a.clone().project(cam), b.clone().project(cam)];
      // O alfinete é alto e o texto fica embaixo: sobra mais espaço nessas duas pontas.
      if (Math.max(Math.abs(p.x), Math.abs(q.x)) < 0.64 && p.y > -0.48 && q.y < 0.54) break;
    }
  }
  function aim(x: number, z: number, angle: number, pitch: number, D: number) {
    cam.position.set(x - Math.sin(angle) * Math.cos(pitch) * D, Math.sin(pitch) * D, z - Math.cos(angle) * Math.cos(pitch) * D);
    cam.lookAt(x, 2, z);
    cam.updateMatrixWorld();
  }

  const mix = (a: number, b: number, x: number) => a + (b - a) * x;
  function pose(t: number) {
    const tall = cam.aspect < 1;
    /* Linha da rota: arranca do caminhão, corre pelas ruas e pousa no endereço */
    const run = ramp(t, LINE_FROM, LINE_TO);
    const head = run * track.length;
    // Descida até o caminhão, voo atrás da linha e subida até o plano final.
    const down = ramp(t, APPROVED_UNTIL - 0.5, LINE_FROM + 0.3);
    const rise = ramp(t, LINE_TO - 0.5, LINE_TO + 1.7);
    const drift = t * 0.012;

    const chase = track.eye(head + 18);
    const fly = heading(track.eye, clamp(head, 40, Math.max(41, track.length - 40)), 36) + 0.3 - 0.5 * run;
    // O giro vai sempre pelo lado mais curto.
    const near0 = (a: number, b: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a));
    const low = tall ? 165 : 135;
    const D = Math.exp(mix(mix(Math.log(tall ? 1150 : 850), Math.log(low), down), Math.log(overview.D), rise));
    const pitch = mix(mix(1.3, 0.6, down), overview.pitch, rise);
    const x = mix(mix(mid.x, chase[0], down), mid.x, rise);
    const z = mix(mix(mid.y, chase[1], down), mid.y, rise);
    const angle = mix(mix(near0(fly, overview.angle) - 0.35, fly, down), near0(fly, overview.angle), rise);
    aim(x, z, angle + drift * (1 - rise * 0.5), pitch, D);

    // Do alto, a linha engrossa e o caminhão cresce, como os símbolos de um mapa.
    const far = clamp((Math.log(D) - Math.log(150)) / (Math.log(620) - Math.log(150)));
    lineGeo.forEach((g) => g.setDrawRange(0, Math.floor(run * (track.line.length - 1)) * 6));
    lines[2].material.opacity = lines[3].material.opacity = far;
    lines[2].visible = lines[3].visible = far > 0.01;

    /* Caminhão parado no começo da rota, com o motor ligado, saindo bem devagar no fim */
    const d = 6 + 9 * ramp(t, LINE_TO + 0.6, MAP_END + 2);
    const back = track.at(d - 6);
    const front = track.at(d + 14);
    const scale = TRUCK * mix(1, 2.6, far);
    truck.scale.setScalar(scale);
    truck.position.set(back[0], 0.7, back[1]);
    truck.rotation.y = Math.atan2(front[0] - back[0], front[1] - back[1]) + Math.PI;
    truck.translateZ(3 * scale);
    truck.visible = down > 0.2;
    body.position.y = 0.01 * Math.sin(t * 46);
    wheels.forEach((w) => (w.rotation.x = -d / 0.49 / TRUCK));

    /* A cidade cresce do chão enquanto a câmera desce */
    blocks.scale.y = trees.scale.y = Math.max(0.001, ramp(t, APPROVED_UNTIL - 0.3, LINE_FROM + 0.5));

    /* Alfinete cai no endereço quando a linha chega e solta duas ondas */
    const land = LINE_TO - 0.25;
    const drop = clamp((t - land + 0.45) / 0.45);
    const bounce = t > land ? Math.exp(-(t - land) * 4) * Math.abs(Math.sin((t - land) * 9)) : 0;
    const pinSize = (Math.min(D, 900) + 40) * (tall ? 0.16 : 0.14);
    pin.visible = drop > 0;
    pin.position.set(0, ((1 - drop) ** 2 * 1.6 + bounce * 0.16) * pinSize + 0.5, 0);
    pin.scale.set(0.8, 1, 1).multiplyScalar(pinSize);
    [ring, ring2].forEach((r, i) => {
      const k = clamp((t - land - i * 0.4) / 1.6);
      r.visible = k > 0 && k < 1;
      r.scale.setScalar(pinSize * (0.15 + 0.9 * (1 - (1 - k) ** 3)));
      r.material.opacity = 0.8 * (1 - k) ** 1.5;
    });

    const fog = scene.fog as THREE.Fog;
    fog.near = D * 1.5;
    fog.far = D * 1.7 + 700;

    const wide = clamp(D * 0.85, 150, 560);
    const box = sun.shadow.camera;
    Object.assign(box, { left: -wide, right: wide, top: wide, bottom: -wide, near: 1, far: 1800 });
    box.updateProjectionMatrix();
    sun.target.position.set(x, 0, z);
    sun.position.copy(side).multiplyScalar(800).add(sun.target.position);
  }

  function render(t: number) {
    pose(t);
    renderer.render(scene, cam);
  }

  async function warm() {
    pose(5);
    await renderer.compileAsync(scene, cam);
    for (const t of [0, LINE_FROM + 0.8, MAP_END - 1]) {
      await new Promise((r) => setTimeout(r, 30));
      render(t);
    }
  }

  function dispose() {
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
      const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
      for (const x of mats) {
        for (const v of Object.values(x)) if (v instanceof THREE.Texture) v.dispose();
        x.dispose();
      }
    });
    forgetGlow();
    forgetWhite();
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
  }

  return {
    canvas,
    resize,
    warm,
    render,
    lighter() {
      if (light) return;
      light = true;
      resize(...size);
    },
    dispose,
  };
}
