import * as THREE from 'three';
import { NOISE, drawn, seeded } from './tools';

/** Direção do sol nascente, no fim da estrada. */
export const SUN = new THREE.Vector3(0.1, 0.075, -1).normalize();
export const HAZE = new THREE.Color('#7a3b3c');

export type Reflection = { noise: THREE.Texture; tex: { value: THREE.Texture | null }; res: { value: THREE.Vector2 }; sea: { value: number } };

export function buildSky(noise: THREE.Texture): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { sun: { value: SUN }, glow: { value: 1 }, tNoise: { value: noise } },
    vertexShader: 'varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.); gl_Position = p.xyww; }',
    fragmentShader: `varying vec3 d; uniform vec3 sun; uniform float glow; ${NOISE}
      void main(){
        vec3 v = normalize(d); float y = max(v.y, 0.);
        vec3 c = mix(vec3(.86,.3,.1), vec3(.5,.14,.19), smoothstep(0., .13, y));
        c = mix(c, vec3(.15,.095,.24), smoothstep(.08, .34, y));
        c = mix(c, vec3(.018,.024,.07), smoothstep(.26, .8, y));
        float s = max(dot(v, sun), 0.);
        float away = smoothstep(-.4, 1., v.z * -1.);
        c *= mix(.22, 1., away);
        vec2 q = vec2(v.x / (y + .16), 1. / (y + .16));
        float cl = smoothstep(.46, .82, fbm(q * vec2(1.1, 2.6) + 4.)) * smoothstep(.02, .12, y) * smoothstep(.75, .25, y);
        c = mix(c, vec3(1., .46, .26) * (.32 + 1.5 * pow(s, 5.)), cl * .6 * away);
        c += vec3(1., .52, .2) * (pow(s, 8.) * .34 + pow(s, 70.) * .7) * glow;
        c += vec3(1., .74, .42) * (smoothstep(.9994, .99992, s) * 5. + pow(s, 900.) * 1.6) * glow;
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), mat);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  return sky;
}

/** Montanhas em três camadas, cada vez mais claras com a distância. */
export function buildMountains(): THREE.Group {
  const g = new THREE.Group();
  const layers: [number, number, string, number][] = [
    [-620, 74, '#8d4a4a', 11],
    [-460, 46, '#5f3040', 5],
    [-320, 24, '#351d30', 23],
  ];
  layers.forEach(([z, height, color, seed]) => {
    const rnd = seeded(seed);
    const waves = Array.from({ length: 7 }, (_, i) => [rnd() * 6.28, (0.004 + rnd() * 0.004) * (i + 1), 1 / (i + 1)]);
    const n = 180;
    const w = 1500;
    const pos: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= n; i++) {
      const x = (i / n - 0.5) * w;
      const ridge = waves.reduce((s, [p, f, a]) => s + (1 - Math.abs(Math.sin(x * f + p))) * a, 0) / 2.6;
      // O vale por onde a estrada passa fica aberto para o sol.
      const valley = 0.22 + 0.78 * Math.min(1, Math.abs(x - 40) / 260) ** 1.3;
      pos.push(x, -6, z, x, Math.max(1, ridge * height * valley), z);
      if (i < n) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    g.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, fog: false, side: THREE.DoubleSide })));
  });
  return g;
}

/** Estrada molhada sobre o mar. O chão é desenhado no shader e reflete a cena, borrada na vertical como em piso com água. */
export function buildRoad(refl: Reflection, softness: number): THREE.Mesh {
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.62, metalness: 0 });
  mat.onBeforeCompile = (s) => {
    s.uniforms.tMirror = refl.tex;
    s.uniforms.uRes = refl.res;
    s.uniforms.tNoise = { value: refl.noise };
    s.uniforms.uSea = refl.sea;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vW; uniform sampler2D tMirror; uniform float uSea; uniform vec2 uRes; float wet; float sea; float grain; ${NOISE}
        // O reflexo vem da tela, já com a curva de cor: volta para luz, com as partes claras mais fortes.
        vec3 wetLook(vec2 uv){ vec3 c = texture2D(tMirror, uv).rgb; c *= c; return c * (.85 + 1.6 * c * c); }`)
      .replace(
        '#include <color_fragment>',
        `vec2 p = vW.xz; float far = clamp(1. - length(vW - cameraPosition) / 60., 0., 1.);
         grain = mix(.5, grit(p * 60.) * .6 + noise(p * 20.) * .4, far);
         float patches = fbm(p * vec2(.42, .2) + 3.);
         wet = smoothstep(.36, .62, patches);
         vec3 tar = mix(vec3(.052,.05,.056), vec3(.02,.02,.026), wet) * (.6 + .8 * grain);
         float aa = fwidth(p.x) * 1.2 + .012;
         float worn = .55 + .45 * noise(p * 9.);
         float dash = smoothstep(.0, .06, fract(p.y / 7.) - .02) * smoothstep(.0, .06, .5 - fract(p.y / 7.));
         float mid = (smoothstep(.075 + aa, .075, abs(p.x + 2.05))) * dash;
         float side = smoothstep(.07 + aa, .07, abs(p.x - 2.35)) + smoothstep(.07 + aa, .07, abs(p.x + 6.05));
         tar = mix(tar, vec3(.8,.5,.09), mid * worn * .85);
         tar = mix(tar, vec3(.62), min(side, 1.) * worn * .8);
         sea = step(6., abs(p.x + 1.45));
         tar = mix(tar, vec3(.006, .009, .016), sea);
         wet = mix(wet, 1., sea);
         diffuseColor.rgb = tar;`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(.86, .34, wet), .5, sea);')
      .replace(
        '#include <opaque_fragment>',
        `vec3 V = normalize(cameraPosition - vW);
         float fres = pow(1. - clamp(V.y, 0., 1.), 4.);
         vec2 uv = gl_FragCoord.xy / uRes;
         uv += (vec2(noise(p * 6.), other(p * 6.)) - .5) * vec2(.007, .02) * (1.4 - wet) * far;
         // Ondas do mar: quebram o reflexo do sol em brilhos.
         vec2 sw = p * vec2(.5, 1.7);
         float near = clamp(90. / length(vW - cameraPosition), 0., 1.);
         uv += (vec2(fbm(sw + uSea * .35), fbm(sw * 1.3 - uSea * .28)) - .47) * vec2(.05, .13) * sea * near;
         float blur = mix(.05, .012, wet) * ${softness.toFixed(1)};
         vec3 m = wetLook(uv) * .3;
         m += wetLook(uv + vec2(.002, blur)) * .2 + wetLook(uv - vec2(.002, blur)) * .2;
         m += wetLook(uv + vec2(-.003, blur * 2.2)) * .15 + wetLook(uv - vec2(-.003, blur * 2.2)) * .15;
         outgoingLight += m * mix(mix(.05, .16, sea), .95, fres) * mix(.1, .85, wet);
         #include <opaque_fragment>`,
      );
  };
  const road = new THREE.Mesh(new THREE.PlaneGeometry(400, 760, 1, 1).rotateX(-Math.PI / 2), mat);
  road.position.set(0, 0, -300);
  road.receiveShadow = true;
  return road;
}

const softDot = () =>
  drawn(64, 64, (g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(0.18, 'rgba(255,255,255,.55)');
    r.addColorStop(0.45, 'rgba(255,255,255,.16)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
  }, false);

let dot: THREE.Texture | null = null;
/** Brilho de lâmpada, sempre de frente para a câmera. */
export function glow(color: string, size: number, strength = 1): THREE.Sprite {
  dot ??= softDot();
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: new THREE.Color(color).multiplyScalar(strength), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
  s.scale.setScalar(size);
  return s;
}
export function forgetGlow() {
  dot?.dispose();
  dot = null;
}

/** Postes acesos ao longo da pista: ao passar por eles, a velocidade aparece. */
export function buildPosts(): THREE.Group {
  const g = new THREE.Group();
  const n = 22;
  const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.09, 7, 8).translate(0, 3.5, 0), new THREE.MeshStandardMaterial({ color: '#17151a', roughness: 0.6 }), n);
  const arm = new THREE.InstancedMesh(new THREE.BoxGeometry(1.9, 0.07, 0.09).translate(0.9, 6.95, 0), pole.material, n);
  const head = new THREE.InstancedMesh(new THREE.BoxGeometry(0.62, 0.05, 0.2).translate(1.75, 6.9, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd9a0').multiplyScalar(5), fog: false }), n);
  const m = new THREE.Matrix4();
  for (let i = 0; i < n; i++) {
    const z = 4 - i * 17;
    m.makeTranslation(-7.5, 0.3, z);
    [pole, arm, head].forEach((k) => k.setMatrixAt(i, m));
    const light = glow('#ffb869', 2.6, 0.9);
    light.position.set(-5.8, 6.85, z);
    g.add(light);
  }
  // Tachões refletivos na borda da pista.
  const studs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.045, 0.1), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffc46b').multiplyScalar(2) }), 60);
  for (let i = 0; i < 60; i++) studs.setMatrixAt(i, m.makeTranslation(2.6, 0.02, 2 - i * 4));
  // Mureta dos dois lados, entre a pista e o mar.
  const concrete = new THREE.MeshStandardMaterial({ color: '#4a434a', roughness: 0.8 });
  const rail = new THREE.MeshStandardMaterial({ color: '#8d8690', roughness: 0.4 });
  for (const x of [-7.5, 4.6]) {
    const curb = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.42, 620), concrete);
    curb.position.set(x, 0.21, -290);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 620, 8).rotateX(Math.PI / 2), rail);
    bar.position.set(x, 0.78, -290);
    const legs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.05, 0.4, 0.07), rail, 90);
    for (let i = 0; i < 90; i++) legs.setMatrixAt(i, m.makeTranslation(x, 0.6, 14 - i * 3));
    g.add(curb, bar, legs);
  }
  g.add(pole, arm, head, studs);
  g.traverse((o) => (o.frustumCulled = false));
  return g;
}

/**
 * Partículas calculadas a partir do tempo da cena: poeira no ar, sopro da porta batendo e fumaça do escapamento.
 * `idle` move só o que não depende do roteiro, para a espera pelo Pix não congelar.
 */
export function buildParticles() {
  const rnd = seeded(77);
  const born: number[] = [];
  const pos: number[] = [];
  const vel: number[] = [];
  const kind: number[] = [];
  const add = (t: number, p: number[], v: number[], k: number) => {
    born.push(t);
    pos.push(...p);
    vel.push(...v);
    kind.push(k);
  };
  for (let i = 0; i < 160; i++) add(0, [(rnd() - 0.5) * 11, rnd() * 4.2, 5 - rnd() * 16], [(rnd() - 0.5) * 0.16, (rnd() - 0.3) * 0.07, (rnd() - 0.5) * 0.16], 0);
  for (let i = 0; i < 90; i++) {
    const side = rnd();
    const x = side < 0.33 ? -1.2 : side < 0.66 ? 1.2 : 0;
    add(0, [x + (rnd() - 0.5) * 0.2, 1 + rnd() * 2.3, 0.08], [(x || (rnd() - 0.5) * 0.6) * (0.4 + rnd() * 0.9), (rnd() - 0.35) * 0.7, 0.5 + rnd() * 1.9], 1);
  }
  for (let i = 0; i < 70; i++) add(i / 70, [0.95 + rnd() * 0.05, 0.42, -0.35], [0.35 + rnd() * 0.5, 0.16 + rnd() * 0.36, 0.5 + rnd() * 0.8], 2);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('vel', new THREE.Float32BufferAttribute(vel, 3));
  geo.setAttribute('born', new THREE.Float32BufferAttribute(born, 1));
  geo.setAttribute('kind', new THREE.Float32BufferAttribute(kind, 1));
  const uniforms = { slam: { value: -1 }, idle: { value: 0 }, engine: { value: 0 }, truckZ: { value: 0 }, scale: { value: 1 } };
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms,
    vertexShader: `attribute vec3 vel; attribute float born; attribute float kind; uniform float slam, idle, engine, truckZ, scale; varying float a; varying float k;
      void main(){ vec3 p = position; float size = .02; k = kind; a = 0.;
        if (kind < .5) { p += vel * idle + vec3(0., sin(idle * .7 + position.x * 3.) * .06, 0.); a = .5; }
        else if (kind < 1.5) { float t = max(slam, 0.); float e = 1. - exp(-t * 3.2); p += vel * e * .8; size = .16 + e * .75; a = slam < 0. ? 0. : .055 * exp(-t * 2.6); }
        else { float t = fract(idle * .55 + born); p += vel * t * 2.1; p.z += truckZ; size = .14 + t * .95; a = engine * .07 * (1. - t) * smoothstep(0., .08, t); }
        vec4 mv = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * mv; gl_PointSize = size * scale / max(-mv.z, .1); }`,
    fragmentShader: `varying float a; varying float k; void main(){ float r = length(gl_PointCoord - .5) * 2.; float s = smoothstep(1., 0., r); 
        vec3 c = k < .5 ? vec3(1., .74, .42) : vec3(.62, .47, .42); gl_FragColor = vec4(c, a * s * (k < .5 ? s : 1.)); 
        #include <colorspace_fragment>
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return { points, uniforms };
}
