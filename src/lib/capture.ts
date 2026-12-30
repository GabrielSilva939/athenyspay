/** O que a câmera está vendo, em contas simples: serve para orientar a pessoa e disparar sozinha. Nada sai do aparelho. */
import type { Crop } from './photo';

export type Side = 'top' | 'right' | 'bottom' | 'left';
export const SIDES: Side[] = ['top', 'right', 'bottom', 'left'];

/**
 * Lados do documento que estão perto da moldura. A borda de um documento é uma linha comprida em que a luz muda
 * sempre para o mesmo lado; letras e estampas mudam para os dois e se anulam na média.
 */
export function sidesOf(gray: ArrayLike<number>, w: number, h: number, frame: Crop): Record<Side, boolean> {
  const find = (upright: boolean, line: number): boolean => {
    const from = upright ? frame.y : frame.x, size = upright ? frame.h : frame.w;
    const band = Math.round((upright ? frame.w : frame.h) * 0.13);
    const max = upright ? w : h;
    const at = (across: number, along: number) => (upright ? gray[along * w + across] : gray[across * w + along]);
    const found: { at: number; up: boolean }[] = [];
    // A linha é lida em quatro pedaços para aceitar um documento um pouco torto.
    for (let part = 0; part < 4; part++) {
      const a = Math.round(from + size * (0.14 + part * 0.18)), b = Math.round(from + size * (0.32 + part * 0.18));
      let best = 0, where = 0, up = false;
      for (let x = Math.max(3, Math.round(line - band)); x <= Math.min(max - 4, Math.round(line + band)); x++) {
        let sum = 0, rise = 0, fall = 0;
        for (let y = a; y < b; y++) {
          const d = (at(x + 1, y) + at(x + 2, y) - at(x - 1, y) - at(x - 2, y)) / 2;
          sum += d;
          if (d > 6) rise++;
          else if (d < -6) fall++;
        }
        // Quase todo o trecho precisa mudar para o mesmo lado: uma linha de texto tem falhas entre as letras.
        if (Math.max(rise, fall) < (b - a) * 0.8) continue;
        const strength = Math.abs(sum / (b - a));
        if (strength > best) { best = strength; where = x; up = sum > 0; }
      }
      if (best >= 10) found.push({ at: where, up });
    }
    return found.length >= 3 && found.every((f, i) => f.up === found[0].up && (!i || Math.abs(f.at - found[i - 1].at) <= band * 0.45));
  };
  return { top: find(false, frame.y), right: find(true, frame.x + frame.w), bottom: find(false, frame.y + frame.h), left: find(true, frame.x) };
}

/** Quanto a imagem mudou desde a anterior, em blocos de 8x8 para o granulado da câmera não contar como movimento. */
export function motionOf(a: ArrayLike<number>, b: ArrayLike<number>, w: number, h: number): number {
  let sum = 0, blocks = 0;
  for (let y = 0; y + 8 <= h; y += 8) for (let x = 0; x + 8 <= w; x += 8) {
    let d = 0;
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) d += a[(y + j) * w + x + i] - b[(y + j) * w + x + i];
    sum += Math.abs(d / 64);
    blocks++;
  }
  return blocks ? sum / blocks : 0;
}

export function lightOf(gray: ArrayLike<number>, w: number, area: Crop): { mean: number; glare: number } {
  let sum = 0, hot = 0, n = 0;
  for (let y = Math.round(area.y); y < Math.round(area.y + area.h); y++) for (let x = Math.round(area.x); x < Math.round(area.x + area.w); x++) {
    const v = gray[y * w + x];
    sum += v;
    if (v >= 251) hot++;
    n++;
  }
  return n ? { mean: sum / n, glare: hot / n } : { mean: 0, glare: 0 };
}

export interface Advice { text: string; ok: boolean }

/**
 * Contagem até o disparo, de 0 a 1. Com as quatro bordas leva perto de um segundo; com três, o dobro, porque uma
 * linha impressa pode se passar por borda. Um tremor de mão só atrasa um pouco, não zera.
 */
export function countUp(now: number, ok: boolean, seen: number): number {
  if (seen < 3) return 0;
  return Math.max(0, Math.min(1, now + (ok ? (seen === 4 ? 1 / 6 : 1 / 13) : -1 / 4)));
}

export function adviseDoc(look: { sides: Record<Side, boolean>; motion: number; mean: number; glare: number }, opts: { paper: boolean; frameText: string }): Advice {
  const seen = SIDES.filter((s) => look.sides[s]).length;
  if (look.mean < 45) return { text: 'Está escuro. Procure mais luz', ok: false };
  if (seen < 2) return { text: opts.frameText, ok: false };
  if (seen < 3) return { text: 'Quase lá. Ajuste até as bordas acenderem', ok: false };
  if (!opts.paper && look.glare > 0.05) return { text: 'Tem reflexo. Incline um pouco o documento', ok: false };
  if (look.motion > 5) return { text: 'Segure firme', ok: false };
  return { text: 'Isso, não mexa', ok: true };
}

/** Rosto medido na imagem original da câmera (sem espelhar). `turn` vai de -1 a 1: negativo quando a pessoa vira para a direita dela. */
export interface Face { x: number; y: number; w: number; h: number; turn: number }
export type SelfieStage = 'frente' | 'lado' | 'documento';
export type TurnTo = 'direita' | 'esquerda';
export const TURNED = 0.5;

/** Orientação dos dois momentos automáticos. O do documento é no botão: não dá para saber sozinho se ele está legível. */
export function adviseSelfie(stage: 'frente' | 'lado', face: Face | null, oval: Crop, to: TurnTo): Advice {
  if (!face) return { text: stage === 'frente' ? 'Coloque o rosto no oval' : `Vire o rosto devagar para a ${to}`, ok: false };
  if (stage === 'lado') {
    const right = to === 'direita' ? -face.turn : face.turn;
    if (right >= TURNED) return { text: 'Isso, segure assim', ok: true };
    return { text: right > 0.2 ? 'Mais um pouco' : `Vire o rosto devagar para a ${to}`, ok: false };
  }
  const dx = (face.x + face.w / 2 - (oval.x + oval.w / 2)) / oval.w, dy = (face.y + face.h / 2 - (oval.y + oval.h / 2)) / oval.h;
  const size = face.h / oval.h;
  if (size < 0.42) return { text: 'Chegue mais perto', ok: false };
  if (size > 0.95) return { text: 'Afaste um pouco', ok: false };
  if (Math.abs(dx) > 0.2 || Math.abs(dy) > 0.24) return { text: 'Centralize o rosto no oval', ok: false };
  if (Math.abs(face.turn) > 0.22) return { text: 'Olhe para a câmera', ok: false };
  return { text: 'Isso, não mexa', ok: true };
}

/** Quanto o rosto está virado, pela distância do nariz até cada lado do rosto. */
export function turnOf(leftEdgeX: number, noseX: number, rightEdgeX: number): number {
  const width = rightEdgeX - leftEdgeX;
  return width > 0 ? Math.max(-1, Math.min(1, ((noseX - leftEdgeX) / width) * 2 - 1)) : 0;
}
