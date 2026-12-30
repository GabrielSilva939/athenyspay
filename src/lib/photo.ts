/** Fotos dos documentos no navegador: recorte, redução até o limite e um aviso simples de qualidade. */

export const PHOTO_MAX_BYTES = 1024 * 1024; // mesmo limite do servidor

export interface Crop { x: number; y: number; w: number; h: number }
export type PhotoIssue = 'escura' | 'clara' | 'tremida' | 'pequena' | 'sem_rosto';

export const ISSUE_TEXT: Record<PhotoIssue, string> = {
  escura: 'A foto parece escura. Procure um lugar com mais luz.',
  clara: 'A foto parece clara demais. Desligue o flash e evite o reflexo.',
  tremida: 'A foto parece tremida ou fora de foco. Apoie o celular e tente de novo.',
  pequena: 'A imagem é pequena e os dados podem ficar ilegíveis.',
  sem_rosto: 'Não achei a foto do titular. Confira se este é o lado com a foto e se ela está nítida.',
};

/**
 * Brilho médio e nitidez de uma imagem em cinza (0 a 255). A nitidez é a força das bordas comparada
 * ao contraste da própria foto, para um documento claro e um escuro serem medidos do mesmo jeito.
 * Serve de aviso para a pessoa, nunca para recusar a foto.
 */
export function measureGray(gray: ArrayLike<number>, w: number, h: number): { mean: number; sharp: number } {
  let sum = 0, sq = 0;
  for (let i = 0; i < w * h; i++) { sum += gray[i]; sq += gray[i] * gray[i]; }
  const mean = sum / (w * h);
  const variance = sq / (w * h) - mean * mean;
  // Média de 3x3 antes: sem ela, o granulado da câmera no escuro passa por nitidez.
  const soft = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    soft[i] = (gray[i - w - 1] + gray[i - w] + gray[i - w + 1] + gray[i - 1] + gray[i] + gray[i + 1] + gray[i + w - 1] + gray[i + w] + gray[i + w + 1]) / 9;
  }
  let lap = 0;
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    const i = y * w + x;
    const v = 4 * soft[i] - soft[i - 1] - soft[i + 1] - soft[i - w] - soft[i + w];
    lap += v * v;
  }
  return { mean, sharp: variance < 4 ? 0 : lap / ((w - 4) * (h - 4)) / variance };
}

export function issuesOf(m: { mean: number; sharp: number }, longest: number): PhotoIssue[] {
  const out: PhotoIssue[] = [];
  if (m.mean < 50) out.push('escura');
  else if (m.mean > 238) out.push('clara');
  if (m.sharp < 0.004) out.push('tremida');
  if (longest < 640) out.push('pequena');
  return out;
}

/** Parte do vídeo ou da foto que está dentro da moldura, com uma folga em volta. `box` e `frame` em pixels da tela. */
export function cropToFrame(source: { w: number; h: number }, box: Crop, frame: Crop, slack: number): Crop {
  const scale = Math.max(box.w / source.w, box.h / source.h); // o vídeo cobre a tela toda (object-fit: cover)
  const offX = (source.w * scale - box.w) / 2, offY = (source.h * scale - box.h) / 2;
  const pad = frame.w * slack;
  const x0 = Math.max(0, (frame.x - box.x - pad + offX) / scale), y0 = Math.max(0, (frame.y - box.y - pad + offY) / scale);
  const x1 = Math.min(source.w, (frame.x - box.x + frame.w + pad + offX) / scale), y1 = Math.min(source.h, (frame.y - box.y + frame.h + pad + offY) / scale);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function draw(source: CanvasImageSource, crop: Crop, longest: number): HTMLCanvasElement {
  const scale = Math.min(1, longest / Math.max(crop.w, crop.h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(crop.w * scale));
  canvas.height = Math.max(1, Math.round(crop.h * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: longest <= 640 });
  if (!ctx) throw new Error('sem canvas');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, crop.x, crop.y, crop.w, crop.h, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export function grayOf(canvas: HTMLCanvasElement): Float32Array {
  const px = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
  const gray = new Float32Array(canvas.width * canvas.height);
  for (let i = 0; i < gray.length; i++) gray[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
  return gray;
}

/** Transforma a imagem em JPG de até 1 MB e diz se ela parece ruim. */
export async function toPhoto(source: CanvasImageSource, crop: Crop): Promise<{ blob: Blob; issues: PhotoIssue[] }> {
  const small = draw(source, crop, 640);
  const issues = issuesOf(measureGray(grayOf(small), small.width, small.height), Math.max(crop.w, crop.h));
  for (const longest of [1800, 1400, 1000]) {
    const canvas = draw(source, crop, longest);
    for (const quality of [0.85, 0.7, 0.55]) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (blob && blob.size <= PHOTO_MAX_BYTES) return { blob, issues };
    }
  }
  throw new Error('não coube');
}

export async function fileToPhoto(file: File): Promise<{ blob: Blob; issues: PhotoIssue[] }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('imagem inválida'));
      el.src = url;
    });
    return await toPhoto(img, { x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Junta os momentos da selfie em uma imagem só, com a legenda de cada um, para a equipe comparar lado a lado. */
export function selfieSheet(front: HTMLCanvasElement, side: HTMLCanvasElement, holding: HTMLCanvasElement, turnedTo: string): HTMLCanvasElement {
  const H = 1200, half = H / 2, small = 450;
  const wide = Math.round(Math.min(1600, (holding.width / holding.height) * H));
  const sheet = document.createElement('canvas');
  sheet.width = small + wide;
  sheet.height = H;
  const ctx = sheet.getContext('2d');
  if (!ctx) throw new Error('sem canvas');
  const put = (img: HTMLCanvasElement, x: number, y: number, w: number, h: number, label: string) => {
    const scale = Math.max(w / img.width, h / img.height);
    const sw = w / scale, sh = h / scale;
    ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
    ctx.fillStyle = 'rgba(0,0,0,.62)';
    ctx.fillRect(x, y + h - 44, w, 44);
    ctx.fillStyle = '#fff';
    ctx.font = '600 24px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, x + w / 2, y + h - 14, w - 16);
  };
  put(front, 0, 0, small, half, 'De frente');
  put(side, 0, half, small, half, `Virando para a ${turnedTo}`);
  put(holding, small, 0, wide, H, 'Com o documento');
  return sheet;
}
