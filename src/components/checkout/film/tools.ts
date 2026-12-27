import * as THREE from 'three';

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
/** 0 antes de `a`, 1 depois de `b`, suave no meio. */
export const ramp = (t: number, a: number, b: number) => {
  const x = clamp((t - a) / (b - a));
  return x * x * x * (x * (x * 6 - 15) + 10);
};
export const easeIn = (x: number) => x * x * x;

/** Curva suave que passa por todos os pontos, para a câmera não dar tranco de um para o outro. */
export function path(keys: [number, ...number[]][]) {
  const n = keys.length;
  const slope = keys.map((k, i) =>
    k.slice(1).map((_, c) => {
      const a = keys[Math.max(0, i - 1)];
      const b = keys[Math.min(n - 1, i + 1)];
      return i === 0 || i === n - 1 ? 0 : (b[c + 1] - a[c + 1]) / (b[0] - a[0]);
    }),
  );
  return (t: number): number[] => {
    if (t <= keys[0][0]) return keys[0].slice(1);
    if (t >= keys[n - 1][0]) return keys[n - 1].slice(1);
    const i = keys.findIndex((k) => k[0] > t) - 1;
    const [a, b] = [keys[i], keys[i + 1]];
    const d = b[0] - a[0];
    const x = (t - a[0]) / d;
    const [x2, x3] = [x * x, x * x * x];
    return a.slice(1).map((p, c) => (2 * x3 - 3 * x2 + 1) * p + (x3 - 2 * x2 + x) * d * slope[i][c] + (3 * x2 - 2 * x3) * b[c + 1] + (x3 - x2) * d * slope[i + 1][c]);
  };
}

/** Sorteio com semente: a cena sai igual todas as vezes. */
export function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

export function drawn(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void, color = true): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  paint(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Escreve em uma linha, diminuindo a letra até caber. */
export function fitText(g: CanvasRenderingContext2D, text: string, x: number, y: number, width: number, size: number, weight = 700) {
  let px = size;
  do g.font = `${weight} ${px}px Inter, system-ui, sans-serif`;
  while (g.measureText(text).width > width && (px -= 2) > 10);
  g.fillText(text, x, y);
  return px;
}

/** Foto recortada em quadrado. Se não carregar (endereço externo sem permissão), a cena segue sem ela. */
export async function squarePhoto(url: string | null, size = 768): Promise<HTMLCanvasElement | null> {
  if (!url) return null;
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const g = c.getContext('2d')!;
    g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
    g.getImageData(0, 0, 1, 1);
    return c;
  } catch {
    return null;
  }
}

/**
 * Ruído em textura, que se repete sem emenda. Ler pontos prontos custa bem menos do que calcular no shader,
 * tanto para desenhar no celular quanto para compilar no Windows.
 * R: manchas de 1 unidade. G: grão fino. B: outra mancha, independente. A: nuvem com quatro níveis de detalhe.
 */
export function noiseTexture(): THREE.DataTexture {
  const n = 256;
  const layer = (cells: number, seed: number) => {
    const rnd = seeded(seed);
    const grid = Array.from({ length: cells * cells }, rnd);
    const k = cells / n;
    const out = new Float32Array(n * n);
    for (let y = 0; y < n; y++) {
      const v = y * k;
      const y0 = Math.floor(v);
      const fy = (v - y0) ** 2 * (3 - 2 * (v - y0));
      const [r0, r1] = [y0 * cells, ((y0 + 1) % cells) * cells];
      for (let x = 0; x < n; x++) {
        const u = x * k;
        const x0 = Math.floor(u);
        const x1 = (x0 + 1) % cells;
        const fx = (u - x0) ** 2 * (3 - 2 * (u - x0));
        const top = grid[r0 + x0] * (1 - fx) + grid[r0 + x1] * fx;
        out[y * n + x] = top * (1 - fy) + (grid[r1 + x0] * (1 - fx) + grid[r1 + x1] * fx) * fy;
      }
    }
    return out;
  };
  const [a, b, c, d] = [layer(8, 11), layer(16, 23), layer(32, 37), layer(64, 51)];
  const [fine, other] = [layer(128, 71), layer(8, 97)];
  const data = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    data[i * 4] = a[i] * 255;
    data[i * 4 + 1] = fine[i] * 255;
    data[i * 4 + 2] = other[i] * 255;
    data[i * 4 + 3] = (a[i] * 0.5 + b[i] * 0.25 + c[i] * 0.125 + d[i] * 0.0625) * 255;
  }
  const t = new THREE.DataTexture(data, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Leituras do ruído: uma unidade do shader corresponde a uma mancha. */
export const NOISE = /* glsl */ `
uniform sampler2D tNoise;
float noise(vec2 p){ return texture2D(tNoise, p / 8.).r; }
float other(vec2 p){ return texture2D(tNoise, p / 8.).b; }
float grit(vec2 p){ return texture2D(tNoise, p / 128.).g; }
float fbm(vec2 p){ return texture2D(tNoise, p / 8.).a; }
`;

export type Logo = { image: HTMLCanvasElement; paper: string };

/**
 * Logo da loja sem as sobras em volta, com a cor de fundo em que ele fica legível: a do próprio arquivo,
 * quando ele não é transparente; senão clara para logo escuro e escura para logo claro.
 */
export async function readLogo(url: string | null): Promise<Logo | null> {
  if (!url) return null;
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = url;
    await img.decode();
    const k = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight));
    const [w, h] = [Math.max(1, Math.round(img.naturalWidth * k)), Math.max(1, Math.round(img.naturalHeight * k))];
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(img, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h).data;
    if (px[3] > 250) return { image: c, paper: `rgb(${px[0]} ${px[1]} ${px[2]})` };
    let [left, right, top, bottom, light, count] = [w, 0, h, 0, 0, 0];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (px[i + 3] < 40) continue;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
        light += px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11;
        count++;
      }
    }
    if (!count) return null;
    const image = document.createElement('canvas');
    image.width = right - left + 1;
    image.height = bottom - top + 1;
    image.getContext('2d')!.drawImage(c, -left, -top);
    return { image, paper: light / count > 150 ? '#26262c' : '#f6efe3' };
  } catch {
    return null;
  }
}

/** Faixa com a marca da loja: o logo ou, sem ele, o nome sobre a cor da loja. */
export function brandBand(g: CanvasRenderingContext2D, label: { brand: string; accent: string; onAccent: string; logo?: Logo | null }, x: number, y: number, w: number, h: number, room: number) {
  g.fillStyle = label.logo?.paper ?? label.accent;
  g.fillRect(x, y, w, h);
  if (!label.logo) {
    g.fillStyle = label.onAccent;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    fitText(g, label.brand, x + w / 2, y + h * 0.52, w * room, h * 0.62);
    return;
  }
  g.fillStyle = label.accent;
  g.fillRect(x, y, w, h * 0.06);
  g.fillRect(x, y + h * 0.94, w, h * 0.06);
  const { image } = label.logo;
  const k = Math.min((w * room) / image.width, (h * 0.66) / image.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(image, x + (w - image.width * k) / 2, y + (h - image.height * k) / 2, image.width * k, image.height * k);
}
