import * as THREE from 'three';
import { CAPITALS, NEIGHBORS, STATES, findRoute, project, roads, type Point } from './route';
import type { City } from '@/lib/physical';
import { clamp, drawn, fitText, ramp } from './tools';
import { buildTruck, forgetWhite, type Label } from './truck';
import { forgetGlow } from './world';

/**
 * Filme do pagamento aprovado: o Brasil inteiro em relevo, visto do alto, e a rota tracejada que sai da cidade
 * da loja e corre pelas rodovias até a cidade do comprador. O caminhão fica no começo do caminho: a entrega
 * ainda leva dias. Como no outro filme, tudo sai do tempo `t`.
 */

/** Os mesmos tempos estão em arrival-film.tsx. */
export const APPROVED_UNTIL = 1.9;
/** Os traços saem do caminhão e chegam à cidade do comprador entre estes dois momentos. */
const LINE_FROM = 2.9;
const LINE_TO = 5.4;
export const SETTLED_AT = 6;

const SEA = '#2c5f70';
const AIR = '#17323d';
/** Altura do Brasil sobre o mar. */
const TOP = 9;

export type MapInput = Omit<Label, 'to' | 'place'> & { photo: HTMLCanvasElement | null; initial: string; from: City | null; to: City };
export type MapFilm = {
  canvas: HTMLCanvasElement;
  resize: (w: number, h: number) => void;
  warm: () => Promise<void>;
  render: (t: number) => void;
  lighter: () => void;
  dispose: () => void;
};

/** Caminho com curvas suaves e pontos a cada `step`, para andar por ele em distância. */
function smoothTrack(route: Point[], step: number) {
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
  const rough = even(route);
  const line = rough.map((_, i): Point => {
    const n = Math.min(4, i, rough.length - 1 - i);
    let [x, z, w] = [0, 0, 0];
    for (let k = -n; k <= n; k++) {
      const g = 1 - Math.abs(k) / (n + 1);
      x += rough[i + k][0] * g;
      z += rough[i + k][1] * g;
      w += g;
    }
    return [x / w, z / w];
  });
  const length = (line.length - 1) * step;
  return {
    line,
    length,
    at: (d: number): Point => {
      const f = clamp(d / step, 0, line.length - 1.001);
      const i = Math.floor(f);
      const next = line[i + 1] ?? line[i];
      return [line[i][0] + (next[0] - line[i][0]) * (f - i), line[i][1] + (next[1] - line[i][1]) * (f - i)];
    },
  };
}

/* ---------- Brasil em relevo ---------- */

/** Folha onde o país é pintado: mesma medida nos dois lados. */
const SHEET = 480;

function paintBrazil(px: number, chosen: Set<string>, accent: string) {
  const t = drawn(px, px, (g) => {
    const k = px / SHEET;
    g.setTransform(k, 0, 0, k, px / 2, px / 2);
    const trace = (ring: Point[]) => {
      ring.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p)));
      g.closePath();
    };
    g.fillStyle = '#f1e6d4';
    g.fillRect(-SHEET, -SHEET, SHEET * 2, SHEET * 2);
    const tones = ['#f7ecd9', '#ecdcc2', '#f2e4cd', '#e6d3b5'];
    STATES.forEach((s, i) => {
      g.beginPath();
      s.rings.forEach(trace);
      g.fillStyle = tones[(i * 7) % 4];
      g.fill();
      if (!chosen.has(s.uf)) return;
      g.globalAlpha = 0.55;
      g.fillStyle = accent;
      g.fill();
      g.globalAlpha = 1;
    });
    g.lineCap = g.lineJoin = 'round';
    for (const main of [false, true]) {
      g.strokeStyle = main ? '#bfa27a' : '#d3bf9f';
      g.lineWidth = main ? 0.42 : 0.24;
      g.beginPath();
      for (const [a, b] of roads(main)) {
        g.moveTo(...a);
        g.lineTo(...b);
      }
      g.stroke();
    }
    g.strokeStyle = '#ffffff';
    g.lineWidth = 1.1;
    g.beginPath();
    for (const s of STATES) s.rings.forEach(trace);
    g.stroke();
    /* Sigla dos estados e um ponto em cada capital */
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = 'rgba(120,92,58,.62)';
    for (const s of STATES) {
      const ring = s.rings.reduce((a, b) => (b.length > a.length ? b : a));
      const [xs, ys] = [ring.map((p) => p[0]), ring.map((p) => p[1])];
      const wide = Math.max(...xs) - Math.min(...xs);
      if (wide < 18) continue;
      g.font = `700 ${Math.min(13, wide * 0.17)}px Inter, system-ui, sans-serif`;
      g.fillText(s.uf, xs.reduce((a, b) => a + b, 0) / xs.length, ys.reduce((a, b) => a + b, 0) / ys.length);
    }
    for (const [, x, y] of CAPITALS) {
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(x, y, 1.5, 0, 7);
      g.fill();
      g.fillStyle = '#a38a6a';
      g.beginPath();
      g.arc(x, y, 0.95, 0, 7);
      g.fill();
    }
  });
  t.anisotropy = 16;
  // A folha é lida direto pelas medidas do mapa.
  t.repeat.set(1 / SHEET, 1 / SHEET);
  t.offset.set(0.5, 0.5);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Chapa com a forma de um contorno, deitada no chão. Cada uma passa um pouco da borda, para não abrir fresta entre vizinhas. */
function slab(rings: Point[][], height: number) {
  const shapes = rings.map((r) => new THREE.Shape(r.map((p) => new THREE.Vector2(p[0], -p[1]))));
  return new THREE.ExtrudeGeometry(shapes, { depth: height, bevelEnabled: true, bevelOffset: 0.3, bevelSize: 0, bevelThickness: 0.01, bevelSegments: 1 }).rotateX(-Math.PI / 2);
}

/* ---------- Marcas sobre o mapa ---------- */

const sprite = (map: THREE.Texture, order: number) => {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, toneMapped: false, fog: false, transparent: true }));
  s.renderOrder = order;
  return s;
};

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
  const s = sprite(map, 10);
  s.center.set(0.5, 28 / 480);
  return s;
}

/** Placa com o nome da cidade. */
function buildName({ city, uf }: City) {
  const map = drawn(640, 128, (g) => {
    const text = `${city}, ${uf}`;
    g.font = '700 58px Inter, system-ui, sans-serif';
    const w = Math.min(600, g.measureText(text).width + 64);
    g.shadowColor = 'rgba(40,26,8,.3)';
    g.shadowBlur = 14;
    g.shadowOffsetY = 4;
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.roundRect(320 - w / 2, 18, w, 88, 44);
    g.fill();
    g.shadowColor = 'transparent';
    g.fillStyle = '#231b14';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    fitText(g, text, 320, 64, w - 50, 54);
  });
  return sprite(map, 11);
}

function buildClouds() {
  const map = drawn(256, 256, (g) => {
    for (const [x, y, r] of [[92, 140, 74], [150, 118, 88], [186, 150, 60], [128, 160, 70]]) {
      const s = g.createRadialGradient(x, y, 0, x, y, r);
      s.addColorStop(0, 'rgba(255,255,255,.55)');
      s.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = s;
      g.fillRect(0, 0, 256, 256);
    }
  });
  const group = new THREE.Group();
  const spots: [number, number, number][] = [[-210, -170, 150], [230, -120, 130], [170, 150, 150], [-190, 130, 170], [40, -250, 140], [-40, 260, 160]];
  for (const [x, z, size] of spots) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size * 1.5, size).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, fog: false, toneMapped: false }));
    m.position.set(x, 70, z);
    group.add(m);
  }
  return group;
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
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const goal = project(input.to.lat, input.to.lng);
  const origin = input.from ? project(input.from.lat, input.from.lng) : goal;
  const straight = Math.hypot(goal[0] - origin[0], goal[1] - origin[1]);
  // Mesma cidade ou vizinha: não há estrada para mostrar, só o lugar.
  const travels = straight > 2;
  const track = smoothTrack(travels ? findRoute(origin, goal) : [[origin[0] - 0.5, origin[1]], [origin[0] + 0.5, origin[1]]], Math.max(0.25, straight / 400));
  const small = Math.min(window.innerWidth, window.innerHeight) < 700;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(AIR);
  scene.fog = new THREE.Fog(AIR, 900, 2200);
  const cam = new THREE.PerspectiveCamera(30, 1, 5, 6000);

  await breathe();
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(5000, 5000).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: SEA }));
  sea.receiveShadow = true;
  const land = new THREE.Mesh(slab(NEIGHBORS, 1.6), new THREE.MeshLambertMaterial({ color: '#5f7f83' }));
  land.receiveShadow = true;
  scene.add(sea, land);
  await breathe();
  const chosen = new Set([input.to.uf, ...(input.from ? [input.from.uf] : [])]);
  const paint = new THREE.MeshLambertMaterial({ map: paintBrazil(Math.min(small ? 3072 : 4096, renderer.capabilities.maxTextureSize), chosen, input.accent) });
  await breathe();
  const brazil = new THREE.Mesh(slab(STATES.flatMap((s) => s.rings), TOP), [paint, new THREE.MeshLambertMaterial({ color: '#c08d50' })]);
  brazil.castShadow = brazil.receiveShadow = true;
  scene.add(brazil);
  const clouds = buildClouds();
  scene.add(clouds);

  /* Traços da rota: contorno escuro embaixo e a cor da loja em cima */
  const COUNT = 64;
  const dash = new THREE.CapsuleGeometry(0.5, 1, 4, 10).rotateX(Math.PI / 2);
  const dashes = [
    new THREE.InstancedMesh(dash, new THREE.MeshBasicMaterial({ color: '#33251a', toneMapped: false, fog: false }), COUNT),
    new THREE.InstancedMesh(dash, new THREE.MeshBasicMaterial({ color: input.accent, toneMapped: false, fog: false }), COUNT),
  ];
  dashes.forEach((m) => {
    m.frustumCulled = false;
    scene.add(m);
  });

  await breathe();
  const { truck, body, wheels, tails, red, lamps, beams } = buildTruck({ ...input, to: '', place: '' });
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
  const names = { to: buildName(input.to), from: input.from && travels ? buildName(input.from) : null };
  scene.add(pin, names.to);
  if (names.from) scene.add(names.from);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: input.accent, transparent: true, depthWrite: false, toneMapped: false }));
  const ring2 = new THREE.Mesh(ring.geometry, ring.material.clone());
  scene.add(ring, ring2);

  const sun = new THREE.DirectionalLight('#ffe0b8', 3.7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.4;
  sun.shadow.radius = 6;
  Object.assign(sun.shadow.camera, { left: -330, right: 330, top: 330, bottom: -330, near: 1, far: 1400 });
  sun.position.set(-420, 420, 160);
  scene.add(sun, new THREE.HemisphereLight('#d5def0', '#b99a78', 1.9));

  /* Enquadramento: distância em que um conjunto de pontos cabe na tela */
  const PITCH = [1.32, 1.12];
  function aim(x: number, z: number, angle: number, pitch: number, D: number) {
    cam.position.set(x - Math.sin(angle) * Math.cos(pitch) * D, TOP + Math.sin(pitch) * D, z + Math.cos(angle) * Math.cos(pitch) * D);
    cam.lookAt(x, TOP, z);
    cam.updateMatrixWorld();
  }
  /** `room`: quanto do espaço livre da tela os pontos podem ocupar, na largura e na altura. */
  const fits = (points: Point[], center: Point, pitch: number, room: [number, number]) => {
    for (let D = 60; D < 3200; D *= 1.03) {
      aim(center[0], center[1], 0, pitch, D);
      if (points.every((p) => {
        const v = new THREE.Vector3(p[0], TOP, p[1]).project(cam);
        return Math.abs(v.x - free.x) < free.w * room[0] && Math.abs(v.y - free.y) < free.h * room[1];
      })) return D;
    }
    return 3200;
  };
  const edges = STATES.flatMap((s) => s.rings.flat().filter((_, i) => i % 6 === 0));
  const mid: Point = [(origin[0] + goal[0]) / 2, (origin[1] + goal[1]) / 2];
  const whole = { center: [6, 10] as Point, D: 1000 };
  const close = { center: mid, D: 600 };

  let size: [number, number] = [2, 2];
  let light = false;
  /** Parte da tela sem texto nem botões, em medidas de -1 a 1: centro e metade do tamanho. */
  const free = { x: 0, y: 0, w: 1, h: 1 };
  const ratio = Math.min(window.devicePixelRatio || 1, 2);

  function resize(w: number, h: number) {
    size = [w, h];
    const tall = w < h;
    renderer.setPixelRatio(Math.min(light ? 1.25 : ratio, Math.sqrt((light ? 1.1e6 : 2.8e6) / (w * h))));
    renderer.setSize(w, h, false);
    cam.aspect = w / h;
    // Texto e botões ficam embaixo no celular e à direita em tela deitada (.fx-end no CSS): o mapa usa o resto.
    free.w = tall ? 1 : 1 - (Math.min(380, w * 0.38) + 40) / w;
    free.h = tall ? 1 - Math.min(0.46, 290 / h) : 1;
    free.x = tall ? 0 : free.w - 1;
    free.y = 1 - free.h;
    cam.setViewOffset(w, h, (-free.x * w) / 2, (free.y * h) / 2, w, h);
    cam.updateProjectionMatrix();
    whole.D = fits(edges, whole.center, PITCH[0], [0.98, 0.94]);
    const tight = fits(track.line.filter((_, i) => i % 8 === 0).concat([goal]), mid, PITCH[1], [0.62, 0.45]);
    // Aproxima para a rota ser lida, mas o Brasil continua em volta.
    close.D = clamp(tight, whole.D * (tall ? 0.97 : 0.94), whole.D * 1.12);
    // Quanto menos aproxima, mais o país fica no centro.
    const pull = 0.72 + 0.28 * clamp((close.D / whole.D - 0.88) / 0.12);
    close.center = [mid[0] + (whole.center[0] - mid[0]) * pull, mid[1] + (whole.center[1] - mid[1]) * pull];
  }

  const mix = (a: number, b: number, x: number) => a + (b - a) * x;
  const spot = new THREE.Object3D();
  function pose(t: number) {
    const tall = cam.aspect < 1;
    /* O país inteiro, de longe; depois a câmera inclina e chega perto da rota */
    const near = ramp(t, APPROVED_UNTIL + 0.2, LINE_TO + 0.2);
    const D = Math.exp(mix(Math.log(whole.D * (1.12 - 0.12 * ramp(t, 0, APPROVED_UNTIL + 0.6))), Math.log(close.D), near));
    const x = mix(whole.center[0], close.center[0], near);
    const z = mix(whole.center[1], close.center[1], near);
    aim(x, z, -0.1 + 0.1 * near + Math.sin(t * 0.25) * 0.025, mix(PITCH[0], PITCH[1], near), D);
    /** Tamanho de um item que ocupa uma parte da altura da tela. */
    const unit = 2 * D * Math.tan((cam.fov * Math.PI) / 360) * (tall ? Math.min(1, cam.aspect * 1.5) : 1);

    /* Traços: nascem no caminhão, correm até a cidade e depois seguem andando devagar */
    const head = ramp(t, LINE_FROM, LINE_TO) * track.length;
    const width = unit * 0.0047;
    const gap = Math.max(width * 3.1, track.length / (COUNT - 2));
    const flow = (Math.max(0, t - LINE_FROM) * width * 1.6) % gap;
    for (let i = 0; i < COUNT; i++) {
      const d = i * gap + flow;
      const grow = travels ? clamp((head - d) / gap) * clamp((track.length - d) / gap) * clamp(d / gap) : 0;
      const p = track.at(d);
      const q = track.at(d + gap * 0.3);
      const b = track.at(d - gap * 0.3);
      spot.position.set(p[0], TOP + 0.2, p[1]);
      spot.rotation.set(0, Math.atan2(q[0] - b[0], q[1] - b[1]), 0);
      const long = (gap * 0.56) / 2;
      for (const [k, extra] of [[0, 1.6], [1, 1]] as const) {
        spot.position.y = TOP + (k ? 0.5 : 0.2);
        spot.scale.set(width * extra * grow, 0.3 * Math.min(1, grow * 4), (long + (extra - 1) * width * 0.5) * grow);
        spot.updateMatrix();
        dashes[k].setMatrixAt(i, spot.matrix);
      }
    }
    dashes.forEach((m) => (m.instanceMatrix.needsUpdate = true));

    /* Caminhão no começo da rota, com o motor ligado */
    const show = ramp(t, LINE_FROM - 0.75, LINE_FROM - 0.15);
    const scale = (unit * 0.05) / 7.4;
    const nose = track.at(Math.min(track.length, gap * 3));
    truck.visible = show > 0.001;
    truck.scale.setScalar(scale * show);
    truck.rotation.set(0, travels ? Math.atan2(nose[0] - origin[0], nose[1] - origin[1]) + Math.PI : -Math.PI / 2 - 0.5, 0);
    truck.position.set(origin[0], TOP + 0.4 + (1 - show) * unit * 0.12, origin[1]);
    // Em rota curta ele fica atrás da cidade, para não cobrir o caminho.
    truck.translateZ(scale * (travels ? 5.2 - 4.8 * clamp(track.length / (scale * 7.4) - 0.8) : 3.7));
    if (!travels) truck.position.z += unit * 0.09;
    body.position.y = 0.014 * Math.sin(t * 46);
    wheels.forEach((w) => (w.rotation.x = -t * 2));

    /* Alfinete cai na cidade quando os traços chegam */
    const land = LINE_TO - 0.2;
    const drop = clamp((t - land + 0.45) / 0.45);
    const bounce = t > land ? Math.exp(-(t - land) * 4) * Math.abs(Math.sin((t - land) * 9)) : 0;
    const pinSize = unit * 0.115;
    pin.visible = drop > 0;
    pin.position.set(goal[0], TOP + ((1 - drop) ** 2 * 1.6 + bounce * 0.16) * pinSize + 0.5, goal[1]);
    pin.scale.set(0.8, 1, 1).multiplyScalar(pinSize);
    [ring, ring2].forEach((r, i) => {
      const k = clamp((t - land - i * 0.4) / 1.6);
      r.visible = k > 0 && k < 1;
      r.position.set(goal[0], TOP + 0.7, goal[1]);
      r.scale.setScalar(pinSize * (0.1 + 0.6 * (1 - (1 - k) ** 3)));
      r.material.opacity = 0.9 * (1 - k) ** 1.5;
    });

    /* Nomes das duas cidades: a de cima do alfinete e a de baixo do caminhão */
    const label = unit * (tall ? 0.29 : 0.24);
    const room = 1 - (label * 0.5) / (D * Math.tan((cam.fov * Math.PI) / 360) * cam.aspect);
    const tag = (s: THREE.Sprite, at: Point, y: number, on: number) => {
      s.position.set(at[0], TOP, at[1]);
      // Cidade perto da beira da tela: a placa anda para dentro.
      const side = spot.position.copy(s.position).project(cam).x;
      s.center.set(0.5 + ((side - clamp(side, -room, room)) / (1 - room)) * 0.5, y);
      s.scale.set(label, label / 5, 1);
      s.material.opacity = on;
      s.visible = on > 0.01;
    };
    tag(names.to, goal, -(pinSize * 0.97) / (label / 5), ramp(t, land + 0.1, land + 0.6));
    if (names.from) tag(names.from, origin, 1 + (unit * (goal[1] < origin[1] ? 0.028 : -0.06)) / (label / 5), ramp(t, LINE_FROM - 0.3, LINE_FROM + 0.2));

    clouds.children.forEach((c, i) => {
      (c as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material.opacity = 0.85 * (1 - 0.75 * near);
      c.position.y = 60 + i * 4;
    });
    clouds.position.x = t * 3;
    const fog = scene.fog as THREE.Fog;
    fog.near = D * 1.15;
    fog.far = D * 2.3;
  }

  function render(t: number) {
    pose(t);
    renderer.render(scene, cam);
  }

  async function warm() {
    pose(5);
    await renderer.compileAsync(scene, cam);
    for (const t of [0, LINE_FROM + 0.8, SETTLED_AT]) {
      await breathe();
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
