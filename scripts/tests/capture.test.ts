import assert from 'node:assert/strict';
import test from 'node:test';
import { adviseDoc, adviseSelfie, countUp, lightOf, motionOf, sidesOf, turnOf, type Face } from '../../src/lib/capture';

const W = 260, H = 200, frame = { x: 34, y: 34, w: 192, h: 132 };
/** Mesa escura com um retângulo claro, granulado e, se pedido, torto. */
function scene(doc: { x: number; y: number; w: number; h: number } | null, { tilt = 0, table = 70, paper = 215, text = false } = {}) {
  const g = new Float32Array(W * H);
  let seed = 7;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    seed = (seed * 16807) % 2147483647;
    let v = table;
    const lx = x - (y - H / 2) * tilt, ly = y + (x - W / 2) * tilt;
    if (doc && lx >= doc.x && lx < doc.x + doc.w && ly >= doc.y && ly < doc.y + doc.h) v = text && lx > doc.x + 9 && lx < doc.x + doc.w - 9 && ly > doc.y + 9 && ly < doc.y + doc.h - 9 && Math.floor(y / 5) % 2 === 0 && Math.floor(x / 3) % 2 === 0 ? 40 : paper;
    g[y * W + x] = v + (seed % 13) - 6;
  }
  return g;
}
const seen = (g: Float32Array) => Object.values(sidesOf(g, W, H, frame)).filter(Boolean).length;

test('as quatro bordas acendem com o documento na moldura, mesmo um pouco torto', () => {
  assert.equal(seen(scene({ x: 36, y: 36, w: 188, h: 128 })), 4);
  assert.equal(seen(scene({ x: 40, y: 40, w: 180, h: 120 }, { tilt: 0.04, text: true })), 4);
});

test('mesa vazia, texto cobrindo a tela e documento longe não acendem as bordas', () => {
  assert.equal(seen(scene(null)), 0);
  assert.ok(seen(scene({ x: -10, y: -10, w: 300, h: 240 }, { text: true })) < 2);
  assert.ok(seen(scene({ x: 100, y: 80, w: 60, h: 42 })) < 2);
});

test('documento branco em mesa branca não engana: fica para o botão', () => {
  assert.ok(seen(scene({ x: 36, y: 36, w: 188, h: 128 }, { table: 212, paper: 216 })) < 3);
});

test('orientação do documento: luz, encaixe, reflexo, firmeza', () => {
  const all = { top: true, right: true, bottom: true, left: true };
  const opts = { paper: false, frameText: 'Encaixe' };
  const good = { sides: all, motion: 1, mean: 150, glare: 0 };
  assert.equal(adviseDoc(good, opts).ok, true);
  assert.match(adviseDoc({ ...good, mean: 20 }, opts).text, /escuro/);
  assert.equal(adviseDoc({ ...good, sides: { ...all, top: false, left: false, right: false } }, opts).text, 'Encaixe');
  assert.match(adviseDoc({ ...good, glare: 0.2 }, opts).text, /reflexo/);
  assert.equal(adviseDoc({ ...good, glare: 0.2 }, { ...opts, paper: true }).ok, true, 'folha branca não é reflexo');
  assert.equal(adviseDoc({ ...good, motion: 20 }, opts).ok, false);
});

test('contagem: quatro bordas em seis leituras, três demoram o dobro, sem bordas zera', () => {
  const ticks = (sides: number) => { let n = 0, v = 0; while (v <= 0.99) { v = countUp(v, true, sides); n++; } return n; };
  assert.equal(ticks(4), 6);
  assert.equal(ticks(3), 13);
  assert.equal(countUp(0.9, true, 2), 0);
  assert.ok(countUp(0.9, false, 4) > 0.5, 'um tremor não zera');
});

test('movimento ignora o granulado e percebe o deslocamento; luz mede só a moldura', () => {
  const a = scene({ x: 36, y: 36, w: 188, h: 128 }), b = scene({ x: 60, y: 56, w: 188, h: 128 });
  assert.equal(motionOf(a, a, W, H), 0);
  assert.ok(motionOf(a, b, W, H) > 5);
  const light = lightOf(new Float32Array(W * H).fill(255), W, frame);
  assert.deepEqual([light.mean, light.glare], [255, 1]);
});

test('selfie: distância, centro, olhar e virar para o lado pedido', () => {
  const oval = { x: 100, y: 100, w: 200, h: 260 };
  const face = (o: Partial<Face> = {}): Face => ({ x: 120, y: 150, w: 160, h: 170, turn: 0, ...o });
  assert.equal(adviseSelfie('frente', face(), oval, 'direita').ok, true);
  assert.match(adviseSelfie('frente', null, oval, 'direita').text, /oval/);
  assert.match(adviseSelfie('frente', face({ h: 70 }), oval, 'direita').text, /perto/);
  assert.match(adviseSelfie('frente', face({ x: 0 }), oval, 'direita').text, /Centralize/);
  assert.match(adviseSelfie('frente', face({ turn: 0.5 }), oval, 'direita').text, /câmera/);
  // Quem vira para a própria direita leva o nariz para a esquerda da imagem sem espelho.
  assert.ok(turnOf(100, 110, 200) < 0);
  assert.equal(adviseSelfie('lado', face({ turn: -0.7 }), oval, 'direita').ok, true);
  assert.equal(adviseSelfie('lado', face({ turn: 0.7 }), oval, 'direita').ok, false, 'lado errado não vale');
  assert.equal(adviseSelfie('lado', face({ turn: 0.7 }), oval, 'esquerda').ok, true);
});
