'use client';

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { adviseDoc, adviseSelfie, countUp, lightOf, motionOf, SIDES, sidesOf, type Face, type SelfieStage, type Side, type TurnTo } from '@/lib/capture';
import { findFace, readyForFaces } from '@/lib/face';
import { cropToFrame, draw, grayOf, selfieSheet, toPhoto, type Crop, type PhotoIssue } from '@/lib/photo';

const NONE: Record<Side, boolean> = { top: false, right: false, bottom: false, left: false };
const rect = (r: DOMRect): Crop => ({ x: r.x, y: r.y, w: r.width, h: r.height });
const whole = (c: HTMLCanvasElement): Crop => ({ x: 0, y: 0, w: c.width, h: c.height });

/**
 * Câmera em tela cheia que orienta e dispara sozinha. No documento, cada borda acende quando é encontrada.
 * Na selfie são três momentos: de frente, virando o rosto e com o documento. O botão funciona sempre.
 */
export function DocCamera({ kind, title, frameText, onShot, onClose, onFail }: {
  kind: string;
  title: string;
  frameText: string;
  onShot: (blob: Blob, issues: PhotoIssue[]) => void;
  onClose: () => void;
  onFail: (text: string) => void;
}) {
  const selfie = kind === 'selfie_documento';
  const paper = kind === 'contrato_social';
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const fail = useRef(onFail);
  fail.current = onFail;
  const [facing, setFacing] = useState<'user' | 'environment'>(selfie ? 'user' : 'environment');
  const [many, setMany] = useState(false);
  const [ready, setReady] = useState(false);
  const [flash, setFlash] = useState(0);
  const [text, setText] = useState('Abrindo a câmera…');
  const [sides, setSides] = useState(NONE);
  const [hold, setHold] = useState(0);
  const [slow, setSlow] = useState(false);
  // Sem o leitor de rosto (aparelho antigo), a selfie vira uma foto só, com o documento.
  const [faces, setFaces] = useState<boolean | null>(selfie ? null : false);
  const [stage, setStage] = useState<SelfieStage>('frente');
  const [turnTo] = useState<TurnTo>(() => (Math.random() < 0.5 ? 'direita' : 'esquerda'));
  const parts = useRef<HTMLCanvasElement[]>([]);
  const lastFace = useRef<Face | null>(null);
  const busy = useRef(false);
  const retries = useRef(0);

  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);
  useEffect(() => { if (selfie) void Promise.race([readyForFaces(), new Promise<boolean>((r) => setTimeout(r, 12_000, false))]).then((ok) => { setFaces(ok); if (!ok) setStage('documento'); }); }, [selfie]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let gone = false;
    setReady(false);
    navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 } } })
      .then(async (s) => {
        if (gone) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        if (video.current) { video.current.srcObject = s; await video.current.play().catch(() => undefined); }
        const cams = await navigator.mediaDevices.enumerateDevices().catch(() => []);
        if (!gone) setMany(cams.filter((c) => c.kind === 'videoinput').length > 1);
      })
      .catch((err: DOMException) => {
        if (gone) return;
        fail.current(err.name === 'NotAllowedError'
          ? 'A câmera está bloqueada neste navegador. Libere no cadeado ao lado do endereço ou escolha uma foto.'
          : err.name === 'NotFoundError' ? 'Não achei câmera neste aparelho. Use o celular ou escolha um arquivo.' : 'Não consegui abrir a câmera. Feche outros apps que usam a câmera ou escolha uma foto.');
      });
    return () => { gone = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, [facing]);

  /** O que está na tela e na moldura, em pixels do vídeo. */
  const areas = useCallback((slack: number) => {
    const v = video.current!, src = { w: v.videoWidth, h: v.videoHeight };
    const view = rect(v.getBoundingClientRect()), box = rect(frame.current!.getBoundingClientRect());
    return { view: cropToFrame(src, view, view, 0), box: cropToFrame(src, view, box, 0), around: cropToFrame(src, view, box, slack) };
  }, []);

  const shoot = useCallback(async (auto: boolean) => {
    const v = video.current;
    if (!v || !v.videoWidth || busy.current) return;
    busy.current = true;
    try {
      const { view, around } = areas(0.06);
      if (selfie && faces && stage !== 'documento') {
        // Retrato 3 por 4 em volta do rosto; sem rosto achado, o meio da tela.
        const f = lastFace.current;
        const h = Math.min(view.h, view.w / 0.75, f ? f.h * 2.2 : view.h), w = h * 0.75;
        const cx = f ? f.x + f.w / 2 : view.x + view.w / 2, cy = f ? f.y + f.h * 0.45 : view.y + view.h / 2;
        const x = Math.max(view.x, Math.min(view.x + view.w - w, cx - w / 2)), y = Math.max(view.y, Math.min(view.y + view.h - h, cy - h / 2));
        parts.current.push(draw(v, { x, y, w, h }, 800));
        navigator.vibrate?.(35);
        setFlash((n) => n + 1);
        setHold(0);
        setStage(stage === 'frente' ? 'lado' : 'documento');
        busy.current = false;
        return;
      }
      let shot: { blob: Blob; issues: PhotoIssue[] };
      if (selfie) {
        const holding = draw(v, view, 1600);
        const sheet = parts.current.length === 2 ? selfieSheet(parts.current[0], parts.current[1], holding, turnTo) : holding;
        shot = await toPhoto(sheet, whole(sheet));
      } else {
        shot = await toPhoto(v, around);
        // Disparo automático que saiu tremido: tenta de novo sozinho antes de incomodar a pessoa.
        if (auto && retries.current < 2 && shot.issues.includes('tremida')) {
          retries.current++;
          setHold(0);
          setText('Ficou tremida. Segure firme, vou tirar de novo');
          setTimeout(() => { busy.current = false; }, 900);
          return;
        }
      }
      v.pause();
      navigator.vibrate?.(35);
      setFlash((n) => n + 1);
      onShot(shot.blob, shot.issues);
    } catch {
      busy.current = false;
      fail.current('Não consegui salvar esta foto. Tente de novo ou escolha um arquivo.');
    }
  }, [areas, faces, onShot, selfie, stage, turnTo]);
  const shootRef = useRef(shoot);
  shootRef.current = shoot;

  // Lê a imagem algumas vezes por segundo, orienta e dispara quando fica boa.
  useEffect(() => {
    if (!ready || faces === null) return;
    let gone = false;
    let timer: ReturnType<typeof setTimeout>;
    let before: Float32Array | null = null;
    let good = 0;
    const started = Date.now();
    setSlow(false);
    const look = async () => {
      const v = video.current;
      if (!v?.videoWidth || busy.current || document.hidden) return;
      if (selfie) {
        if (!faces || stage === 'documento') { setText(faces ? 'Agora segure o documento ao lado do rosto e toque no botão' : frameText); return; }
        const { view, box } = areas(0);
        const small = draw(v, view, 360);
        const k = view.w / small.width;
        const f = await findFace(small);
        if (gone || busy.current) return;
        lastFace.current = f && { x: view.x + f.x * k, y: view.y + f.y * k, w: f.w * k, h: f.h * k, turn: f.turn };
        const tip = adviseSelfie(stage, lastFace.current, box, turnTo);
        good = tip.ok ? good + (stage === 'lado' ? 1 / 2 : 1 / 4) : 0;
        setText(tip.text);
        setHold(good);
        if (good >= 1) { good = 0; await shootRef.current(true); }
        return;
      }
      const { box, around } = areas(0.15);
      const small = draw(v, around, paper ? 300 : 260);
      const k = small.width / around.w;
      const inner = { x: (box.x - around.x) * k, y: (box.y - around.y) * k, w: box.w * k, h: box.h * k };
      const gray = grayOf(small);
      const seen = sidesOf(gray, small.width, small.height, inner);
      const motion = before?.length === gray.length ? motionOf(gray, before, small.width, small.height) : 99;
      before = gray;
      const tip = adviseDoc({ sides: seen, motion, ...lightOf(gray, small.width, inner) }, { paper, frameText });
      good = countUp(good, tip.ok, SIDES.filter((s) => seen[s]).length);
      setSides(seen);
      setText(tip.text);
      setHold(good);
      if (good > 0.99) { good = 0; await shootRef.current(true); }
    };
    const loop = async () => {
      await look().catch(() => undefined);
      if (gone) return;
      if (Date.now() - started > 9000) setSlow(true);
      timer = setTimeout(() => void loop(), 140);
    };
    void loop();
    return () => { gone = true; clearTimeout(timer); };
  }, [ready, faces, stage, selfie, paper, frameText, areas, turnTo]);

  const mirror = facing === 'user';
  const manual = selfie && (stage === 'documento' || !faces);
  const arrow = (turnTo === 'direita') === mirror ? 'right' : 'left';
  const order: SelfieStage[] = ['frente', 'lado', 'documento'];
  return (
    <dialog ref={dialog} className="kc-cam" onCancel={(e) => { e.preventDefault(); onClose(); }} aria-label={title}>
      <video ref={video} muted playsInline onPlaying={() => setReady(true)} className={mirror ? 'mirror' : ''} />
      <div ref={frame} className={`kc-frame ${selfie ? `selfie${stage === 'documento' ? ' holding' : ''}` : paper ? 'page' : 'doc'}${hold ? ' good' : ''}`}>
        {selfie ? <>{stage === 'documento' ? <i /> : null}{stage === 'lado' ? <em className={arrow} aria-hidden><s /><s /><s /></em> : null}</> : SIDES.map((s) => <b key={s} className={`${s}${sides[s] ? ' on' : ''}`} />)}
      </div>
      <div className="kc-tip">
        {selfie && faces ? <ol aria-hidden>{order.map((s) => <li key={s} className={s === stage ? 'now' : order.indexOf(s) < order.indexOf(stage) ? 'ok' : ''} />)}</ol> : null}
        <p aria-live="polite">{ready && faces !== null ? text : 'Abrindo a câmera…'}</p>
      </div>
      <div className="kc-cam-bar">
        <button type="button" onClick={onClose}>Fechar</button>
        <span className={`kc-shut${manual ? ' ask' : ''}`} style={{ '--p': hold } as CSSProperties}>
          <button type="button" className="shutter" onClick={() => void shoot(false)} disabled={!ready || faces === null} aria-label="Tirar foto" />
        </span>
        {many ? <button type="button" onClick={() => setFacing(mirror ? 'environment' : 'user')}>Virar câmera</button> : <span />}
        <small>{manual ? '' : slow ? 'Não disparou? Toque no botão' : 'A foto sai sozinha'}</small>
      </div>
      {flash ? <div key={flash} className="kc-flash" /> : null}
    </dialog>
  );
}
