import { turnOf, type Face } from './capture';

/**
 * Acha o rosto na imagem, dentro do próprio navegador: a foto não vai para nenhum serviço.
 * Só localiza o rosto e para que lado ele está virado. Não reconhece nem compara pessoas.
 */
type Api = typeof import('@vladmandic/face-api');
let loading: Promise<Api> | null = null;

function load(): Promise<Api> {
  loading ??= (async () => {
    const api = await import('@vladmandic/face-api');
    await Promise.all([api.nets.tinyFaceDetector.loadFromUri('/rosto'), api.nets.faceLandmark68TinyNet.loadFromUri('/rosto')]);
    // A primeira leitura é a mais lenta: faz uma em branco agora, para a câmera já abrir pronta.
    const blank = document.createElement('canvas');
    blank.width = blank.height = 224;
    blank.getContext('2d')!.fillRect(0, 0, 224, 224);
    await api.detectAllFaces(blank, new api.TinyFaceDetectorOptions({ inputSize: 224 })).withFaceLandmarks(true);
    return api;
  })();
  loading.catch(() => { loading = null; });
  return loading;
}

/** Deixa tudo carregado antes de a câmera abrir. `false` quando o aparelho não consegue. */
export const readyForFaces = (): Promise<boolean> => load().then(() => true, () => false);

/** O maior rosto da imagem, em pixels dela. Com `frontal`, o mais de frente entre os grandes: a selfie tem três momentos. */
export async function findFace(image: HTMLCanvasElement | HTMLImageElement, size: 224 | 416 | 608 = 224, frontal = false): Promise<Face | null> {
  const api = await load();
  const all = await api.detectAllFaces(image, new api.TinyFaceDetectorOptions({ inputSize: size, scoreThreshold: 0.45 })).withFaceLandmarks(true);
  const found = all.map((f): Face => {
    const { x, y, width, height } = f.detection.box, p = f.landmarks.positions;
    return { x, y, w: width, h: height, turn: turnOf(p[0].x, p[30].x, p[16].x) };
  }).sort((a, b) => b.h - a.h);
  if (!frontal) return found[0] ?? null;
  return found.filter((f) => f.h >= found[0].h * 0.4).sort((a, b) => Math.abs(a.turn) - Math.abs(b.turn))[0] ?? null;
}
