import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { drawn, fitText, seeded } from './tools';
import { glow } from './world';

export type Label = { brand: string; accent: string; onAccent: string; to: string; place: string };

/** Medidas do baú, em metros. A traseira fica em z = 0 e o caminhão aponta para -z. */
const W = 2.4;
const FLOOR = 1.02;
const H = 2.42;
const PAINT = '#1b1b20';
const L = 5.3;

let white: THREE.Texture | null = null;
/**
 * Todos os materiais usam a mesma receita (sempre com textura), para a placa de vídeo compilar um programa só.
 * Sem isso, a cena demora vários segundos para ficar pronta no Windows.
 */
export const solid = (p: THREE.MeshStandardMaterialParameters) => {
  white ??= drawn(2, 2, (g) => {
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 2, 2);
  });
  return new THREE.MeshStandardMaterial({ map: white, ...p });
};
export function forgetWhite() {
  white?.dispose();
  white = null;
}

export const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  return m;
};
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

/** Lateral e portas pintadas com o nome e a cor da loja. */
function livery(w: number, h: number, { brand, accent, onAccent }: Label, rear: boolean) {
  return drawn(w, h, (g) => {
    g.fillStyle = PAINT;
    g.fillRect(0, 0, w, h);
    const band = h * (rear ? 0.3 : 0.34);
    const y = h * (rear ? 0.3 : 0.33);
    g.fillStyle = accent;
    g.fillRect(0, y, w, band);
    if (!rear) {
      g.globalAlpha = 0.35;
      g.fillRect(0, y + band + h * 0.035, w, h * 0.022);
      g.globalAlpha = 1;
    }
    g.fillStyle = onAccent;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    fitText(g, brand, w / 2, y + band / 2 + h * 0.008, w * (rear ? 0.84 : 0.7), band * 0.62);
    // Sujeira leve de estrada na parte de baixo.
    const dirt = g.createLinearGradient(0, h * 0.7, 0, h);
    dirt.addColorStop(0, 'rgba(150,118,92,0)');
    dirt.addColorStop(1, 'rgba(150,118,92,.2)');
    g.fillStyle = dirt;
    g.fillRect(0, h * 0.7, w, h * 0.3);
  });
}

/** Faixa refletiva vermelha e branca, como nos caminhões daqui. */
const safetyTape = () =>
  drawn(256, 32, (g) => {
    for (let i = 0; i < 4; i++) {
      g.fillStyle = i % 2 ? '#f4f1ea' : '#c3281e';
      g.fillRect(i * 64, 0, 64, 32);
    }
  });

export function buildTruck(label: Label) {
  const truck = new THREE.Group();
  const body = new THREE.Group();
  truck.add(body);
  const paint = solid({ color: PAINT, roughness: 0.42, metalness: 0.25 });
  const frame = solid({ color: '#b9b5ad', roughness: 0.42, metalness: 0.3 });
  const black = solid({ color: '#121215', roughness: 0.55 });
  const rubber = solid({ color: '#0d0d0f', roughness: 0.85 });
  const glass = solid({ color: '#0a0d14', roughness: 0.18 });
  const wall = solid({ color: '#c9c0b2', roughness: 0.7 });

  /* Baú */
  const ribs = drawn(512, 256, (g) => {
    g.fillStyle = '#cfc6b7';
    g.fillRect(0, 0, 512, 256);
    for (let i = 0; i < 16; i++) {
      const s = g.createLinearGradient(i * 32, 0, i * 32 + 32, 0);
      s.addColorStop(0, 'rgba(0,0,0,.28)');
      s.addColorStop(0.18, 'rgba(255,255,255,.22)');
      s.addColorStop(0.5, 'rgba(0,0,0,0)');
      s.addColorStop(1, 'rgba(0,0,0,.14)');
      g.fillStyle = s;
      g.fillRect(i * 32, 0, 32, 256);
    }
  });
  const planks = drawn(256, 512, (g) => {
    const rnd = seeded(9);
    for (let i = 0; i < 8; i++) {
      g.fillStyle = `hsl(${26 + rnd() * 6} 30% ${27 + rnd() * 8}%)`;
      g.fillRect(i * 32, 0, 31, 512);
      g.fillStyle = 'rgba(0,0,0,.6)';
      g.fillRect(i * 32 + 31, 0, 1, 512);
      for (let k = 0; k < 26; k++) {
        g.fillStyle = `rgba(20,10,0,${rnd() * 0.18})`;
        g.fillRect(i * 32 + rnd() * 30, rnd() * 512, 1, 30 + rnd() * 120);
      }
    }
  });
  const inner = solid({ map: ribs, roughness: 0.65 });
  const side = solid({ map: livery(1536, 704, label, false), roughness: 0.72 });
  const t = 0.05;
  const mid = FLOOR + H / 2;
  body.add(mesh(box(W, 0.12, L), [black, black, solid({ map: planks, roughness: 0.72 }), black, black, black] as unknown as THREE.Material, 0, FLOOR - 0.06, -L / 2));
  body.add(mesh(box(W + 0.12, t, L + 0.1), [paint, paint, paint, wall, paint, paint] as unknown as THREE.Material, 0, FLOOR + H, -L / 2));
  body.add(mesh(box(t, H, L), [side, inner, paint, paint, paint, paint] as unknown as THREE.Material, W / 2, mid, -L / 2));
  body.add(mesh(box(t, H, L), [inner, side, paint, paint, paint, paint] as unknown as THREE.Material, -W / 2, mid, -L / 2));
  body.add(mesh(box(W + 0.1, H + 0.1, 0.12), [paint, paint, paint, paint, inner, paint] as unknown as THREE.Material, 0, mid, -L));
  // Só faz sombra: fecha as frestas por onde o sol riscaria as paredes de dentro.
  const seal = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  body.add(mesh(box(W + 0.3, 0.3, L + 0.5), seal, 0, FLOOR + H + 0.2, -L / 2 - 0.1), mesh(box(W + 0.3, H + 0.6, 0.3), seal, 0, mid, -L - 0.2));
  const post = new RoundedBoxGeometry(0.09, H + 0.1, 0.12, 2, 0.02);
  for (const x of [-1, 1]) {
    body.add(mesh(post, frame, (x * W) / 2, mid, -0.04), mesh(post, frame, (x * W) / 2, mid, -L));
    body.add(mesh(new RoundedBoxGeometry(0.08, 0.08, L, 2, 0.02), frame, (x * W) / 2, FLOOR + H + 0.02, -L / 2), mesh(new RoundedBoxGeometry(0.08, 0.13, L, 2, 0.02), frame, (x * W) / 2, FLOOR - 0.03, -L / 2));
    const tape = safetyTape();
    tape.wrapS = THREE.RepeatWrapping;
    tape.repeat.set(4, 1);
    body.add(mesh(box(0.004, 0.06, L - 0.3), solid({ map: tape, roughness: 0.3, emissive: '#55201c', emissiveIntensity: 0.25 }), x * (W / 2 + 0.042), FLOOR + 0.02, -L / 2));
    // Luz de LED nas quinas do teto, por dentro.
    const led = mesh(box(0.03, 0.03, L - 0.5), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffe2b4').multiplyScalar(2.2) }), x * (W / 2 - 0.09), FLOOR + H - 0.08, -L / 2);
    led.castShadow = false;
    body.add(led);
  }
  body.add(mesh(new RoundedBoxGeometry(W + 0.09, 0.11, 0.12, 2, 0.02), frame, 0, FLOOR + H + 0.02, -0.04), mesh(new RoundedBoxGeometry(W + 0.09, 0.16, 0.14, 2, 0.02), frame, 0, FLOOR - 0.05, -0.03));

  /* Portas: cada uma leva metade da pintura */
  const rear = livery(1024, 1040, label, true);
  const doors = [-1, 1].map((x) => {
    const hinge = new THREE.Group();
    hinge.position.set((x * (W - 0.02)) / 2, FLOOR + H / 2, 0.02);
    const w = W / 2 - 0.02;
    const half = rear.clone();
    half.repeat.set(0.5, 1);
    half.offset.set(x < 0 ? 0 : 0.5, 0);
    const face = solid({ map: half, roughness: 0.72 });
    hinge.add(mesh(box(w, H - 0.04, 0.055), [frame, frame, frame, frame, face, inner] as unknown as THREE.Material, (-x * w) / 2, 0, 0));
    for (const off of [0.2, 0.62]) {
      const bx = -x * (w - off);
      hinge.add(mesh(new THREE.CylinderGeometry(0.019, 0.019, H - 0.02, 10), frame, bx, 0, 0.055));
      for (const y of [-1, -0.35, 0.35, 1]) hinge.add(mesh(box(0.09, 0.07, 0.05), frame, bx, (y * H) / 2.2, 0.045));
    }
    const lever = mesh(new RoundedBoxGeometry(0.42, 0.045, 0.03, 2, 0.012), frame, -x * (w - 0.4), -0.42, 0.085);
    hinge.add(lever);
    for (const y of [-0.85, 0, 0.85]) hinge.add(mesh(box(0.16, 0.08, 0.03), black, -x * 0.08, y, 0.04));
    const strip = safetyTape();
    hinge.add(mesh(box(w - 0.08, 0.055, 0.004), solid({ map: strip, roughness: 0.3, emissive: '#55201c', emissiveIntensity: 0.25 }), (-x * w) / 2, -H / 2 + 0.12, 0.031));
    body.add(hinge);
    return hinge;
  });

  /* Para-choque, placa e lanternas */
  body.add(mesh(new RoundedBoxGeometry(W, 0.2, 0.12, 3, 0.03), black, 0, 0.62, -0.02));
  const plate = drawn(320, 104, (g) => {
    g.fillStyle = '#f3f3f0';
    g.fillRect(0, 0, 320, 104);
    g.fillStyle = label.accent;
    g.fillRect(0, 0, 320, 22);
    g.fillStyle = '#17171a';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    fitText(g, label.brand.toUpperCase(), 160, 66, 290, 54, 800);
  });
  body.add(mesh(box(0.56, 0.18, 0.012), [black, black, black, black, solid({ map: plate, roughness: 0.4 }), black] as unknown as THREE.Material, 0, 0.63, 0.05));
  const red = solid({ color: '#5a0a08', roughness: 0.25, emissive: '#ff0a03', emissiveIntensity: 0.5 });
  const amber = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff9a2e').multiplyScalar(2.6) });
  const tails: THREE.Sprite[] = [];
  for (const x of [-1, 1]) {
    body.add(mesh(new RoundedBoxGeometry(0.4, 0.13, 0.05, 3, 0.025), red, x * 0.9, 0.63, 0.05));
    const s = glow('#ff2a14', 1.5);
    s.position.set(x * 0.9, 0.63, 0.12);
    tails.push(s);
    body.add(s);
    const top = mesh(box(0.13, 0.045, 0.03), red, x * 1.02, FLOOR + H + 0.03, 0.03);
    body.add(top);
  }
  for (const x of [-0.3, 0, 0.3]) body.add(mesh(box(0.1, 0.04, 0.03), red, x, FLOOR + H + 0.03, 0.03));

  /* Chassi, laterais de proteção e tanque */
  for (const x of [-1, 1]) {
    body.add(mesh(box(0.1, 0.2, L + 1.6), black, x * 0.45, 0.82, -L / 2 - 0.8));
    for (const y of [0.55, 0.78]) body.add(mesh(new RoundedBoxGeometry(0.05, 0.1, 2.1, 2, 0.02), frame, x * 1.14, y, -3.35));
    for (let i = 0; i < 6; i++) {
      const lamp = mesh(box(0.012, 0.035, 0.09), amber, x * (W / 2 + 0.045), FLOOR - 0.03, -0.5 - i * 0.86);
      lamp.castShadow = false;
      body.add(lamp);
    }
    body.add(mesh(box(0.5, 0.46, 0.02), rubber, x * 0.92, 0.42, -0.82));
  }

  /* Cabine: perfil lateral com cantos arredondados */
  const profile = new THREE.Shape();
  profile.moveTo(0, 0.52);
  profile.lineTo(0, 2.72);
  profile.quadraticCurveTo(0.05, 2.86, 0.25, 2.86);
  profile.lineTo(1.05, 2.8);
  profile.quadraticCurveTo(1.25, 2.76, 1.35, 2.55);
  profile.lineTo(1.78, 1.62);
  profile.quadraticCurveTo(1.95, 1.5, 1.98, 1.3);
  profile.lineTo(1.98, 0.52);
  profile.lineTo(0, 0.52);
  const cabGeo = new THREE.ExtrudeGeometry(profile, { depth: 2.06, bevelEnabled: true, bevelSize: 0.07, bevelThickness: 0.07, bevelSegments: 4, curveSegments: 8 }).translate(0, 0, -1.03).rotateY(Math.PI / 2);
  const cab = new THREE.Group();
  cab.position.z = -L - 0.18;
  cab.add(mesh(cabGeo, paint));
  const win = new THREE.Shape();
  win.moveTo(0.35, 1.72);
  win.lineTo(0.35, 2.55);
  win.lineTo(1.08, 2.55);
  win.lineTo(1.5, 1.72);
  const winGeo = new THREE.ExtrudeGeometry(win, { depth: 0.01, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.006, bevelSegments: 2 }).rotateY(Math.PI / 2);
  const chrome = solid({ color: '#ffffff', roughness: 0.3, metalness: 0.2 });
  const accent = solid({ color: label.accent, roughness: 0.35 });
  for (const x of [-1, 1]) {
    cab.add(mesh(winGeo, glass, x > 0 ? 1.1 : -1.115, 0, 0));
    cab.add(mesh(box(0.012, 0.16, 1.9), accent, x * 1.103, 1.42, -1));
    cab.add(mesh(new RoundedBoxGeometry(0.03, 0.045, 0.2, 2, 0.012), chrome, x * 1.11, 1.62, -0.5));
    cab.add(mesh(box(0.008, 1.12, 0.012), black, x * 1.103, 1.1, -0.22), mesh(box(0.008, 1.12, 0.012), black, x * 1.103, 1.1, -1.55));
    cab.add(mesh(new RoundedBoxGeometry(0.1, 0.42, 0.24, 3, 0.04), black, x * 1.34, 2.05, -1.55), mesh(box(0.28, 0.04, 0.04), black, x * 1.2, 2.22, -1.55));
    // Paralama sobre a roda da frente.
    cab.add(mesh(new THREE.TorusGeometry(0.6, 0.07, 8, 20, Math.PI).rotateY(Math.PI / 2), black, x * 1.04, 0.5, -0.98));
    // Farol, com o facho que corta a poeira.
    const lamp = glow('#ffe9c4', 1.9);
    lamp.position.set(x * 0.8, 0.95, -2.14);
    lamp.name = 'lamp';
    cab.add(lamp);
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 2.3, 14, 24, 1, true).rotateX(Math.PI / 2).translate(0, 0, -7),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { on: { value: 0 } },
        vertexShader: 'varying float z; varying vec3 n; varying vec3 v; void main(){ z = -position.z / 14.; vec4 p = modelViewMatrix * vec4(position, 1.); n = normalize(normalMatrix * normal); v = normalize(-p.xyz); gl_Position = projectionMatrix * p; }',
        fragmentShader: 'varying float z; varying vec3 n; varying vec3 v; uniform float on; void main(){ float e = pow(abs(dot(normalize(n), normalize(v))), 2.2); gl_FragColor = vec4(vec3(1., .86, .62) * e * pow(1. - z, 1.8) * .2 * on, 1.); }',
      }),
    );
    beam.position.set(x * 0.8, 0.92, -2.1);
    beam.rotation.x = -0.05;
    beam.name = 'beam';
    cab.add(beam);
  }
  // Defletor no teto e luzes de posição.
  const fin = new THREE.Shape();
  fin.moveTo(0, 2.84);
  fin.lineTo(0, 3.36);
  fin.quadraticCurveTo(0.5, 3.3, 1.02, 2.84);
  cab.add(mesh(new THREE.ExtrudeGeometry(fin, { depth: 1.9, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 }).translate(0, 0, -0.95).rotateY(Math.PI / 2), paint));
  for (const x of [-0.8, -0.4, 0, 0.4, 0.8]) cab.add(mesh(box(0.12, 0.05, 0.06), amber, x, 2.9, -1.12));
  body.add(cab);

  /* Rodas */
  const rim = solid({ color: '#cfcac0', roughness: 0.4, metalness: 0.3 });
  const tyre = new THREE.LatheGeometry([[0.28, -0.15], [0.44, -0.15], [0.485, -0.11], [0.49, 0], [0.485, 0.11], [0.44, 0.15], [0.28, 0.15]].map(([r, y]) => new THREE.Vector2(r, y)), 40).rotateZ(Math.PI / 2);
  const dish = new THREE.LatheGeometry([[0, 0.05], [0.09, 0.06], [0.11, 0.01], [0.22, -0.02], [0.26, 0.09], [0.295, 0.12]].map(([r, y]) => new THREE.Vector2(r, y)), 32).rotateZ(-Math.PI / 2);
  const wheels: THREE.Group[] = [];
  const wheel = (x: number, z: number, dual: boolean) => {
    const g = new THREE.Group();
    g.position.set(x, 0.49, z);
    const out = Math.sign(x);
    g.add(mesh(tyre, rubber));
    if (dual) g.add(mesh(tyre, rubber, -out * 0.33));
    const d = mesh(dish, rim);
    if (out < 0) d.rotation.y = Math.PI;
    d.position.x = out * 0.02;
    g.add(d);
    const nut = new THREE.CylinderGeometry(0.018, 0.018, 0.05, 6).rotateZ(Math.PI / 2);
    for (let i = 0; i < 8; i++) g.add(mesh(nut, chrome, out * 0.05, Math.sin((i / 8) * 6.283) * 0.16, Math.cos((i / 8) * 6.283) * 0.16));
    wheels.push(g);
    truck.add(g);
  };
  for (const x of [-1, 1]) {
    wheel(x * 1.0, -1.45, true);
    wheel(x * 1.02, -L - 1.16, false);
  }

  const lamps = cab.children.filter((c) => c.name === 'lamp') as THREE.Sprite[];
  const beams = cab.children.filter((c) => c.name === 'beam') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[];
  return { truck, body, doors, wheels, tails, red, lamps, beams };
}

/** Caixa de papelão com abas, fita na cor da loja e etiqueta de envio. A foto do produto entra nela. */
export function buildParcel(label: Label, photo: HTMLCanvasElement | null, initial: string) {
  const S = { w: 1.16, h: 0.86, d: 0.92 };
  const g = new THREE.Group();
  const card = (w: number, h: number, seed: number) =>
    drawn(w, h, (c) => {
      const rnd = seeded(seed);
      c.fillStyle = '#b98a57';
      c.fillRect(0, 0, w, h);
      for (let i = 0; i < 1500; i++) {
        c.fillStyle = rnd() > 0.5 ? `rgba(255,226,180,${rnd() * 0.12})` : `rgba(70,38,10,${rnd() * 0.12})`;
        c.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 18, 1);
      }
      for (let x = 0; x < w; x += 7) {
        c.fillStyle = 'rgba(70,38,10,.045)';
        c.fillRect(x, 0, 2, h);
      }
    });
  const plain = solid({ map: card(512, 384, 3), roughness: 0.86 });
  const insideMat = solid({ color: '#8a6238', roughness: 0.95 });
  const frontTex = card(1024, 760, 8);
  const c = (frontTex.image as HTMLCanvasElement).getContext('2d')!;
  // Etiqueta de envio: loja, comprador e cidade. Fica no alto da caixa, longe da legenda da tela.
  c.translate(0, -160);
  c.save();
  c.shadowColor = 'rgba(0,0,0,.35)';
  c.shadowBlur = 14;
  c.fillStyle = '#fbf8f1';
  c.fillRect(312, 236, 400, 330);
  c.restore();
  c.fillStyle = label.accent;
  c.fillRect(312, 236, 400, 74);
  c.textBaseline = 'middle';
  c.fillStyle = label.onAccent;
  fitText(c, label.brand, 336, 275, 352, 40);
  c.fillStyle = '#7a746a';
  c.font = '500 22px Inter, system-ui, sans-serif';
  c.fillText('Para', 336, 344);
  c.fillStyle = '#17171a';
  fitText(c, label.to || 'Você', 336, 382, 352, 40);
  fitText(c, label.place || ' ', 336, 426, 352, 28, 500);
  const rnd = seeded(5);
  for (let x = 336; x < 688; ) {
    const w = 2 + Math.floor(rnd() * 3) * 2;
    c.fillRect(x, 468, w, 72);
    x += w + 3 + Math.floor(rnd() * 3) * 2;
  }
  frontTex.needsUpdate = true;
  const front = solid({ map: frontTex, roughness: 0.84 });

  const th = 0.014;
  g.add(mesh(box(S.w, S.h, th), [plain, plain, plain, plain, front, insideMat] as unknown as THREE.Material, 0, S.h / 2, S.d / 2));
  g.add(mesh(box(S.w, S.h, th), plain, 0, S.h / 2, -S.d / 2), mesh(box(th, S.h, S.d), plain, S.w / 2, S.h / 2, 0), mesh(box(th, S.h, S.d), plain, -S.w / 2, S.h / 2, 0), mesh(box(S.w, th, S.d), insideMat, 0, th, 0));
  const flap = (w: number, d: number, x: number, z: number, axis: 'x' | 'z', dir: number) => {
    const hinge = new THREE.Group();
    hinge.position.set(x, S.h, z);
    hinge.add(mesh(box(w, th, d), plain, axis === 'z' ? (-dir * w) / 2 : 0, 0, axis === 'x' ? (-dir * d) / 2 : 0));
    g.add(hinge);
    return { hinge, axis, dir };
  };
  const flaps = [
    flap(S.w * 0.4, S.d - 0.02, S.w / 2, 0, 'z', 1),
    flap(S.w * 0.4, S.d - 0.02, -S.w / 2, 0, 'z', -1),
    flap(S.w, S.d / 2, 0, S.d / 2, 'x', 1),
    flap(S.w, S.d / 2, 0, -S.d / 2, 'x', -1),
  ];
  const tapeMat = solid({ color: label.accent, roughness: 0.25 });
  const tape = new THREE.Group();
  tape.position.set(-S.w / 2, 0, 0);
  tape.add(mesh(box(S.w, 0.004, 0.11).translate(S.w / 2, 0, 0), tapeMat, 0, S.h + 0.024, 0));
  g.add(tape);
  const ends = [-1, 1].map((x) => {
    const e = mesh(box(0.004, 0.16, 0.11), tapeMat, x * (S.w / 2 + 0.01), S.h - 0.06, 0);
    g.add(e);
    return e;
  });

  const P = 0.8;
  const pic = photo
    ? new THREE.CanvasTexture(photo)
    : drawn(256, 256, (x) => {
        x.fillStyle = label.accent;
        x.fillRect(0, 0, 256, 256);
        x.fillStyle = label.onAccent;
        x.textAlign = 'center';
        x.textBaseline = 'middle';
        x.font = '700 130px Inter, system-ui, sans-serif';
        x.fillText(initial, 128, 136);
      });
  pic.colorSpace = THREE.SRGBColorSpace;
  pic.anisotropy = 8;
  // A foto não recebe luz da cena, para manter as cores do produto.
  const picMat = new THREE.MeshBasicMaterial({ map: pic, toneMapped: false, fog: false });
  const edge = solid({ color: '#f6f2ea', roughness: 0.6 });
  const product = mesh(box(P, P, 0.03), [edge, edge, edge, edge, picMat, edge] as unknown as THREE.Material, 0, 0, 0.1);
  g.add(product);
  return { parcel: g, flaps, tape, ends, product, picMat, size: S, photoSize: P };
}
