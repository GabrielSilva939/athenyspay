import * as THREE from 'three';
import { clamp, easeIn, noiseTexture, path, ramp, readLogo, squarePhoto } from './tools';
import { buildParcel, buildTruck, forgetWhite, type Label } from './truck';
import { HAZE, SUN, buildMountains, buildParticles, buildPosts, buildRoad, buildSky, forgetGlow, type Reflection } from './world';

/**
 * Filme da entrega, em 3D, tocado quando o comprador gera o Pix: a foto do produto entra na caixa,
 * a caixa entra no baú, as portas batem e o caminhão parte para o nascer do sol.
 * Tudo sai do tempo `t`: o mesmo instante dá sempre a mesma imagem.
 */

/** Até HOLD_AT o filme roda sozinho; ali espera o Pix, com o motor ligado. Os mesmos tempos estão em delivery-film.tsx. */
const HOLD_AT = 2.75;
const FILM_END = 5.7;

export type FilmInput = Omit<Label, 'logo'> & { logo: string | null; photo: string | null; initial: string };
export type Film = {
  canvas: HTMLCanvasElement;
  resize: (w: number, h: number) => void;
  /** Compila tudo antes de tocar, para o primeiro segundo não travar. */
  warm: () => Promise<void>;
  render: (t: number, idle: number) => void;
  /** Onde a foto aparece no primeiro quadro, para a foto da página voar até lá. */
  photoRect: () => { left: number; top: number; size: number };
  /** Aparelho lento: desenha com menos pontos e sem perder quadros. */
  lighter: () => void;
  dispose: () => void;
};

const SLAM = 2.32;
const GO = 2.95;

const camera = path([
  // tempo, posição, para onde olha, abertura horizontal mínima
  [0, 0, 2.5, 1.75, 0, 2.42, -0.45, 36],
  [0.55, 0.14, 2.62, 1.85, 0, 2.2, -0.45, 37],
  [1.2, 0.42, 2.42, 2.35, 0, 1.75, -0.6, 36],
  [1.75, 0.35, 1.85, 4.4, 0, 1.85, -1, 37],
  [SLAM, 0.1, 1.2, 6.3, 0, 1.95, -0.6, 37],
  [HOLD_AT, 0.7, 0.95, 6.5, 0.05, 1.85, -0.8, 38],
  [3.35, 2.7, 0.72, 5.3, -0.2, 1.75, -3, 42],
  [3.95, 3.7, 0.85, 1.9, -0.6, 1.75, -8.5, 44],
  [4.6, 2.6, 2.1, -2.6, -0.5, 1.9, -24, 42],
  [FILM_END, 0.6, 5.4, -8, 2.5, 5.2, -70, 40],
]);

const drive = (t: number) => {
  const x = Math.max(0, t - GO);
  return 1.15 * x * x + 1.5 * x * x * x;
};

export async function createFilm(input: FilmInput): Promise<Film | null> {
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
  const [photo, logo] = await Promise.all([squarePhoto(input.photo), readLogo(input.logo)]);
  const label = { ...input, logo };
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.autoClear = true;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(HAZE, 45, 420);
  const cam = new THREE.PerspectiveCamera(40, 1, 0.08, 900);

  /* Tudo o que aparece refletido no chão fica em `mirrored`. */
  const mirrored = new THREE.Group();
  const noise = noiseTexture();
  const sky = buildSky(noise);
  const mountains = buildMountains();
  const posts = buildPosts();
  const { truck, body, doors, wheels, tails, red, lamps, beams } = buildTruck(label);
  const { parcel, flaps, tape, ends, product, photoSize } = buildParcel(label, photo, input.initial);
  body.add(parcel);
  mirrored.add(sky, mountains, posts, truck);
  scene.add(mirrored);
  const refl: Reflection = { noise, tex: { value: null }, res: { value: new THREE.Vector2(1, 1) }, sea: { value: 0 } };
  const road = buildRoad(refl, 1);
  const dust = buildParticles();
  scene.add(road, dust.points);

  /* Luzes: sol baixo por trás, céu frio de um lado e a luz do baú */
  const sun = new THREE.DirectionalLight('#ffa062', 3.6);
  sun.position.copy(SUN).multiplyScalar(30).setY(9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 5;
  Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 8, bottom: -6, near: 1, far: 70 });
  const fill = new THREE.DirectionalLight('#e6cfe0', 1.9);
  fill.position.set(3, 3.5, 9);
  scene.add(sun, sun.target, fill, new THREE.HemisphereLight('#b9a8c6', '#7a5646', 1.35));
  const cargo = new THREE.PointLight('#ffdba6', 0, 9, 1.6);
  cargo.position.set(0, 2.6, -0.45);
  const spill = new THREE.SpotLight('#ffd49a', 0, 14, 0.75, 0.9, 1.4);
  spill.position.set(0, 2.9, -1.2);
  spill.target.position.set(0, 0, 3.4);
  truck.add(cargo, spill, spill.target);

  /* O reflexo é desenhado num canto da própria tela e copiado: assim usa os mesmos programas da cena. */
  let mirror = new THREE.FramebufferTexture(4, 4);
  let ratio = Math.min(window.devicePixelRatio || 1, 2);
  let size: [number, number] = [2, 2];
  let light = false;
  let warm = false;

  function resize(w: number, h: number) {
    size = [w, h];
    // Limite de pontos por quadro: nítido na tela, sem pesar em monitor grande.
    const limit = Math.sqrt((light ? 1.1e6 : 2.6e6) / (w * h));
    const r = Math.min(ratio, limit);
    renderer.setPixelRatio(r);
    renderer.setSize(w, h, false);
    renderer.getDrawingBufferSize(refl.res.value);
    mirror.dispose();
    mirror = new THREE.FramebufferTexture(Math.max(2, Math.floor(refl.res.value.x / 2.5)), Math.max(2, Math.floor(refl.res.value.y / 2.5)));
    // Mesmo formato da tela, que não tem transparência.
    mirror.format = THREE.RGBFormat;
    mirror.internalFormat = 'RGB8';
    mirror.minFilter = mirror.magFilter = THREE.LinearFilter;
    refl.tex.value = mirror;
    dust.uniforms.scale.value = refl.res.value.y / 2 / Math.tan(((cam.fov / 2) * Math.PI) / 180);
    cam.aspect = w / h;
  }

  function lens(minWide: number) {
    const tall = 30;
    const fit = (2 * Math.atan(Math.tan((minWide * Math.PI) / 360) / cam.aspect) * 180) / Math.PI;
    cam.fov = Math.max(tall, fit);
    // No celular, a cena sobe um pouco para o texto de baixo não cobrir o caminhão.
    if (cam.aspect < 1) cam.setViewOffset(size[0], size[1], 0, size[1] * 0.07, size[0], size[1]);
    else cam.clearViewOffset();
    cam.updateProjectionMatrix();
    dust.uniforms.scale.value = refl.res.value.y / 2 / Math.tan(((cam.fov / 2) * Math.PI) / 180);
  }

  function pose(t: number, idle: number) {
    const d = drive(t);
    /* Foto desce, abas fecham, fita passa e a caixa desliza para dentro */
    const down = ramp(t, 0.12, 0.72);
    product.position.y = 1.4 - down * 0.96;
    product.rotation.set(-0.05 * Math.sin(down * Math.PI), 0.1 * Math.sin(down * Math.PI), 0);
    product.visible = t >= 0 && t < 1.15;
    const fold = [ramp(t, 0.56, 0.86), ramp(t, 0.62, 0.92), ramp(t, 0.78, 1.08), ramp(t, 0.72, 1.02)];
    flaps.forEach(({ hinge, axis, dir }, i) => {
      const open = (i === 2 ? 2.95 : 2.15) * (1 - fold[i]);
      if (axis === 'z') hinge.rotation.z = -dir * open;
      else hinge.rotation.x = dir * open;
      hinge.position.y = 0.86 + (i > 1 ? 0.016 : 0);
    });
    const taped = ramp(t, 1.0, 1.32);
    tape.visible = taped > 0.001;
    tape.scale.x = Math.max(0.001, taped);
    ends[0].visible = taped > 0.02;
    ends[1].visible = taped > 0.98;
    parcel.position.set(0, 1.02, -0.62 - 1.75 * ramp(t, 1.28, 1.95));
    parcel.rotation.y = -0.05 * Math.sin(ramp(t, 1.28, 1.95) * Math.PI);

    /* Portas: ganham velocidade, batem e dão um tranco no baú */
    const shut = [clamp((t - 1.62) / (SLAM - 0.08 - 1.62)), clamp((t - 1.7) / (SLAM - 1.7))].map((x) => 0.35 * ramp(x, 0, 1) + 0.65 * easeIn(x));
    const bounce = t > SLAM ? Math.exp(-(t - SLAM) * 9) : 0;
    doors[0].rotation.y = -2.05 * (1 - shut[0]) - 0.012 * bounce * Math.abs(Math.sin((t - SLAM) * 30));
    doors[1].rotation.y = 2.05 * (1 - shut[1]) + 0.012 * bounce * Math.abs(Math.sin((t - SLAM) * 30));
    const open = 1 - (shut[0] + shut[1]) / 2;

    /* Motor, suspensão e saída */
    const engine = ramp(t, SLAM + 0.12, SLAM + 0.4);
    const shake = engine * (1 - ramp(t, GO + 0.6, GO + 1.4) * 0.6);
    const squat = 0.02 * ramp(t, GO, GO + 0.35) * (1 - ramp(t, GO + 1.2, GO + 2.2) * 0.5);
    truck.position.z = -d;
    body.position.y = shake * 0.004 * Math.sin(idle * 58) - bounce * 0.03 * Math.cos((t - SLAM) * 26) - 0.012 * ramp(t, 1.3, 1.6);
    body.rotation.x = squat + bounce * 0.004 * Math.sin((t - SLAM) * 26);
    body.rotation.z = shake * 0.0012 * Math.sin(idle * 41 + 1);
    wheels.forEach((w) => (w.rotation.x = -d / 0.49));

    /* Luzes */
    const start = ramp(t, SLAM + 0.16, SLAM + 0.36);
    const flick = start * (t < SLAM + 0.42 ? 0.75 + 0.25 * Math.sin(t * 90) : 1);
    const stop = start * (1 - 0.45 * ramp(t, GO, GO + 0.3));
    red.emissiveIntensity = 0.35 + 2.4 * stop;
    tails.forEach((s) => ((s.material as THREE.SpriteMaterial).opacity = 0.9 * stop));
    lamps.forEach((s) => ((s.material as THREE.SpriteMaterial).opacity = flick));
    beams.forEach((b) => (b.material.uniforms.on.value = flick));
    cargo.intensity = 5.6 * open;
    spill.intensity = 75 * open;
    sun.intensity = 2.4 + 1.2 * ramp(t, GO, FILM_END);
    (sky.material as THREE.ShaderMaterial).uniforms.glow.value = 0.75 + 0.6 * ramp(t, GO + 0.6, FILM_END);
    renderer.toneMappingExposure = 0.92 + 0.16 * ramp(t, 4.4, FILM_END);
    sun.target.position.set(0, 0, -Math.min(d, 40) - 2);
    sun.position.copy(SUN).multiplyScalar(30).setY(9).add(sun.target.position);

    refl.sea.value = idle;
    dust.uniforms.idle.value = idle;
    dust.uniforms.slam.value = t >= SLAM ? t - SLAM : -1;
    dust.uniforms.engine.value = engine * (1 - ramp(t, GO + 0.9, GO + 1.8));
    dust.uniforms.truckZ.value = -d;

    /* Câmera na mão: respira devagar e sente a batida da porta */
    const [px, py, pz, lx, ly, lz, wide] = camera(t);
    const hand = 0.35 + 0.65 * ramp(t, 0.4, 1.4);
    const rush = ramp(t, 3.3, 3.9) * (1 - ramp(t, 4.4, 5));
    const jolt = bounce * 0.035 * Math.sin((t - SLAM) * 70) + rush * 0.008 * Math.sin(t * 61);
    cam.position.set(px + Math.sin(idle * 0.9) * 0.018 * hand, py + Math.sin(idle * 1.3 + 1) * 0.012 * hand + jolt, pz);
    lens(wide);
    cam.lookAt(lx + Math.sin(idle * 0.7 + 2) * 0.014 * hand, ly + jolt * 0.7, lz);
    cam.rotateZ((-0.02 * ramp(t, 2.9, 3.7) + 0.02 * ramp(t, 4.1, 5)) * 1);
    sky.position.copy(cam.position);
  }

  function render(t: number, idle: number) {
    pose(t, idle);
    // 1. O mundo de cabeça para baixo, em baixa resolução, vira o reflexo do asfalto.
    road.visible = dust.points.visible = false;
    mirrored.scale.y = -1;
    sky.position.y = -cam.position.y;
    // Na primeira vez a sombra ainda não existe, e o desenho precisa dela.
    if (!warm) renderer.shadowMap.needsUpdate = true;
    warm = true;
    const px = renderer.getPixelRatio();
    renderer.setViewport(0, 0, mirror.image.width / px, mirror.image.height / px);
    renderer.render(scene, cam);
    renderer.copyFramebufferToTexture(mirror);
    // 2. A cena de verdade.
    road.visible = dust.points.visible = true;
    mirrored.scale.y = 1;
    sky.position.y = cam.position.y;
    renderer.setViewport(0, 0, ...size);
    renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, cam);
  }

  async function warmUp() {
    pose(0, 0);
    await renderer.compileAsync(scene, cam);
    // Passa por momentos diferentes, para cada textura já estar na placa de vídeo.
    for (const t of [0, 1.2, 2.6, 4.2]) {
      await new Promise((r) => setTimeout(r, 30));
      render(t, t);
    }
  }

  function photoRect() {
    pose(0, 0);
    scene.updateMatrixWorld();
    cam.updateMatrixWorld();
    const at = (x: number, y: number) => product.localToWorld(new THREE.Vector3((x * photoSize) / 2, (y * photoSize) / 2, 0.016)).project(cam);
    const [a, b] = [at(-1, 1), at(1, -1)];
    const left = ((a.x + 1) / 2) * size[0];
    return { left, top: ((1 - a.y) / 2) * size[1], size: ((b.x + 1) / 2) * size[0] - left };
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
    noise.dispose();
    mirror.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
  }

  return {
    canvas,
    resize,
    warm: warmUp,
    render,
    photoRect,
    lighter() {
      if (light) return;
      light = true;
      ratio = Math.min(ratio, 1.25);
      resize(...size);
    },
    dispose,
  };
}

