'use client';

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { cropToFrame, fileToPhoto, ISSUE_TEXT, PHOTO_MAX_BYTES, toPhoto, type PhotoIssue } from '@/lib/photo';
import type { PhoneLink } from '@/app/dashboard/cadastro/kyc-actions';
import { SubmitButton } from './client-ui';

export type DocState = 'missing' | 'pending' | 'approved' | 'rejected';
export interface CaptureItem { kind: string; state: DocState; reviewNote: string | null }

const GUIDE: Record<string, { short: string; title: string; frame: string; tips: string[] }> = {
  contrato_social: { short: 'Contrato social', title: 'Contrato social ou CCMEI', frame: 'Encaixe a página na moldura', tips: ['O PDF original é a melhor opção', 'Precisa aparecer o CNPJ e o nome dos sócios'] },
  doc_frente: { short: 'Frente', title: 'Frente do documento', frame: 'Encaixe a frente do documento na moldura', tips: ['Serve CNH, RG ou passaporte', 'Tire do plástico e evite reflexo', 'Os quatro cantos precisam aparecer'] },
  doc_verso: { short: 'Verso', title: 'Verso do documento', frame: 'Agora vire e encaixe o verso na moldura', tips: ['Use o mesmo documento da frente', 'No passaporte, repita a página da foto'] },
  selfie_documento: { short: 'Selfie', title: 'Selfie com o documento', frame: 'Rosto no oval e o documento ao lado', tips: ['Segure o documento ao lado do rosto', 'Sem boné, óculos escuros ou máscara', 'O rosto e o documento precisam estar nítidos'] },
};
const guideOf = (kind: string) => GUIDE[kind] ?? GUIDE.doc_frente;
const isSent = (s: DocState) => s === 'pending' || s === 'approved';
const STATE_TEXT: Record<DocState, string> = { missing: 'Falta enviar', pending: 'Enviado', approved: 'Aprovado', rejected: 'Refazer' };

/** Desenho de cada passo, no traço dourado da marca. */
function Sketch({ kind }: { kind: string }) {
  return (
    <svg className="kc-sketch" viewBox="0 0 240 160" fill="none" aria-hidden>
      <path className="corner" d="M14 40V22a8 8 0 0 1 8-8h18M200 14h18a8 8 0 0 1 8 8v18M226 120v18a8 8 0 0 1-8 8h-18M40 146H22a8 8 0 0 1-8-8v-18" />
      {kind === 'selfie_documento' ? (
        <>
          <ellipse cx="98" cy="66" rx="25" ry="31" /><path d="M52 134c4-24 22-33 46-33s42 9 46 33" />
          <path className="soft" d="M88 62h.1M108 62h.1M89 80c5 5 13 5 18 0" />
          <rect className="card" x="146" y="62" width="54" height="37" rx="4" /><rect className="soft" x="152" y="69" width="14" height="18" rx="2" /><path className="soft" d="M172 72h22M172 79h18M172 86h22" />
        </>
      ) : kind === 'contrato_social' ? (
        <><path className="card" d="M84 28h54l22 22v82H84z" /><path d="M138 28v22h22" /><path className="soft" d="M98 66h48M98 78h48M98 90h34M98 116c8-10 12 8 20-2s10 4 16 0" /></>
      ) : (
        <>
          <rect className="card" x="42" y="36" width="156" height="88" rx="9" />
          {kind === 'doc_verso' ? (
            <><path className="soft" d="M56 54h62M56 66h74M56 78h54M56 90h66M56 108h128" /><rect className="soft" x="146" y="50" width="38" height="38" rx="3" /><path className="soft" d="M154 58h8v8h-8zM170 58h6M170 70h8M154 74h8M166 80h12" /></>
          ) : (
            <><rect className="soft" x="56" y="52" width="40" height="52" rx="4" /><circle className="soft" cx="76" cy="71" r="8" /><path className="soft" d="M62 98c2-10 8-14 14-14s12 4 14 14M110 58h72M110 72h54M110 86h64M110 100h40" /></>
          )}
        </>
      )}
      <path className="scan" d="M30 30h180" />
    </svg>
  );
}

/** Câmera em tela cheia com moldura. A foto sai recortada na moldura (com folga) e sem espelhar. */
function Camera({ kind, onShot, onClose, onFail }: { kind: string; onShot: (blob: Blob, issues: PhotoIssue[]) => void; onClose: () => void; onFail: (text: string) => void }) {
  const selfie = kind === 'selfie_documento';
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const fail = useRef(onFail);
  fail.current = onFail;
  const [facing, setFacing] = useState<'user' | 'environment'>(selfie ? 'user' : 'environment');
  const [many, setMany] = useState(false);
  const [ready, setReady] = useState(false);
  const [flash, setFlash] = useState(false);

  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);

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

  async function shoot() {
    const v = video.current, f = frame.current;
    if (!v || !f || !v.videoWidth) return;
    const box = v.getBoundingClientRect(), fr = f.getBoundingClientRect();
    const src = { w: v.videoWidth, h: v.videoHeight };
    const view = { x: box.x, y: box.y, w: box.width, h: box.height };
    v.pause();
    setFlash(true);
    try {
      // Selfie: vai tudo o que aparece na tela, para o documento ao lado nunca ser cortado.
      const crop = cropToFrame(src, view, selfie ? view : { x: fr.x, y: fr.y, w: fr.width, h: fr.height }, selfie ? 0 : 0.06);
      const { blob, issues } = await toPhoto(v, crop);
      onShot(blob, issues);
    } catch {
      fail.current('Não consegui salvar esta foto. Tente de novo ou escolha um arquivo.');
    }
  }

  return (
    <dialog ref={dialog} className="kc-cam" onCancel={(e) => { e.preventDefault(); onClose(); }} aria-label={guideOf(kind).title}>
      <video ref={video} muted playsInline onPlaying={() => setReady(true)} className={facing === 'user' ? 'mirror' : ''} />
      <div ref={frame} className={`kc-frame ${selfie ? 'selfie' : kind === 'contrato_social' ? 'page' : 'doc'}`}>{selfie ? <i /> : null}</div>
      <p>{ready ? guideOf(kind).frame : 'Abrindo a câmera…'}</p>
      <div className="kc-cam-bar">
        <button type="button" onClick={onClose}>Fechar</button>
        <button type="button" className="shutter" onClick={() => void shoot()} disabled={!ready || flash} aria-label="Tirar foto" />
        {many ? <button type="button" onClick={() => setFacing(facing === 'user' ? 'environment' : 'user')}>Virar câmera</button> : <span />}
      </div>
      {flash ? <div className="kc-flash" /> : null}
    </dialog>
  );
}

type Shot = { blob: Blob; name: string; url: string | null; issues: PhotoIssue[] };

/**
 * Envio dos documentos, um passo por vez. No painel (sem `token`) ou no celular, pelo link do QR Code (com `token`).
 * Cada documento é enviado assim que a pessoa confirma a foto.
 */
export function DocCapture({ items, token, dataDone = true, submit, phoneLink }: {
  items: CaptureItem[];
  token?: string;
  dataDone?: boolean;
  submit?: () => void | Promise<void>;
  phoneLink?: () => Promise<PhoneLink>;
}) {
  const [states, setStates] = useState<Record<string, DocState>>(() => Object.fromEntries(items.map((i) => [i.kind, i.state])));
  const nextOf = useCallback((s: Record<string, DocState>, after?: string) => {
    const order = items.map((i) => i.kind);
    const from = after ? order.indexOf(after) + 1 : 0;
    return [...order.slice(from), ...order.slice(0, from)].find((k) => !isSent(s[k])) ?? null;
  }, [items]);
  const [step, setStep] = useState<string | null>(() => nextOf(Object.fromEntries(items.map((i) => [i.kind, i.state]))));
  const [camera, setCamera] = useState(false);
  const [shot, setShot] = useState<Shot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [phone, setPhone] = useState<Extract<PhoneLink, { url: string }> | null>(null);
  const [touch, setTouch] = useState(false);
  const [canShoot, setCanShoot] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTouch(matchMedia('(pointer: coarse)').matches);
    setCanShoot(Boolean(navigator.mediaDevices?.getUserMedia));
  }, []);
  useEffect(() => () => { if (shot?.url) URL.revokeObjectURL(shot.url); }, [shot]);

  // Com o QR Code aberto, acompanha as fotos que chegam do celular.
  useEffect(() => {
    if (!phone) return;
    const tick = async () => {
      if (new Date(phone.expiresAt).getTime() <= Date.now()) { setPhone(null); setError('O QR Code venceu. Gere outro para continuar.'); return; }
      if (document.hidden) return;
      const r = await fetch('/api/internal/kyc', { cache: 'no-store' }).catch(() => null);
      if (!r?.ok) return;
      const fresh = Object.fromEntries(((await r.json()).items as CaptureItem[]).map((i) => [i.kind, i.state]));
      setStates(fresh);
      const next = nextOf(fresh);
      setStep(next);
      if (!next) setPhone(null);
    };
    const t = setInterval(() => void tick(), 4000);
    return () => clearInterval(t);
  }, [phone, nextOf]);

  const go = (kind: string) => { setStep(kind); setShot(null); setError(''); setPhone(null); };
  const show = (blob: Blob, name: string, issues: PhotoIssue[]) => {
    setCamera(false);
    setError('');
    // Rosto tem poucas bordas: na selfie a medida de foco daria alarme falso.
    setShot({ blob, name, issues: step === 'selfie_documento' ? issues.filter((i) => i !== 'tremida') : issues, url: blob.type.startsWith('image/') ? URL.createObjectURL(blob) : null });
  };

  async function onPick(e: ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    setError('');
    if (f.type === 'application/pdf') {
      if (f.size > PHOTO_MAX_BYTES) setError('Este PDF passa de 1 MB. Comprima o arquivo ou envie uma foto.');
      else show(f, f.name, []);
      return;
    }
    setBusy(true);
    try {
      const { blob, issues } = await fileToPhoto(f);
      show(blob, f.name.replace(/\.\w+$/, '') + '.jpg', issues);
    } catch {
      setError('Não consegui abrir este arquivo. Envie uma foto em JPG ou PNG, ou um PDF.');
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    if (!shot || !step) return;
    setBusy(true);
    setError('');
    try {
      const fd = new FormData();
      fd.set('kind', step);
      fd.set('file', new File([shot.blob], shot.name, { type: shot.blob.type }));
      if (token) fd.set('token', token);
      const r = await fetch('/api/internal/kyc', { method: 'POST', body: fd });
      const json = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(json.error ?? 'Não foi possível enviar agora. Tente de novo.');
      const fresh = Object.fromEntries((json.items as CaptureItem[]).map((i) => [i.kind, i.state]));
      setStates(fresh);
      setShot(null);
      setStep(nextOf(fresh, step));
    } catch (err) {
      setError(err instanceof TypeError ? 'Sem conexão. Confira a internet e tente de novo.' : (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function openPhone() {
    if (!phoneLink) return;
    setBusy(true);
    setError('');
    const r = await phoneLink().catch(() => ({ erro: 'Não foi possível gerar o QR Code. Tente de novo.' }));
    setBusy(false);
    if ('erro' in r) setError(r.erro);
    else setPhone(r);
  }

  const guide = step ? guideOf(step) : null;
  const note = items.find((i) => i.kind === step && states[i.kind] === 'rejected')?.reviewNote;
  const paper = step === 'contrato_social';
  const pick = <button type="button" key="pick" className={paper || !canShoot ? 'btn-primary' : ''} disabled={busy} onClick={() => file.current?.click()}>{touch && !paper ? 'Escolher da galeria' : 'Escolher arquivo'}</button>;
  const cam = canShoot ? <button type="button" key="cam" className={!paper && (touch || !phoneLink) ? 'btn-primary' : ''} disabled={busy} onClick={() => { setError(''); setCamera(true); }}>{touch ? 'Abrir câmera' : 'Usar a câmera daqui'}</button> : null;
  const qr = phoneLink && !touch ? <button type="button" key="qr" className={paper ? '' : 'btn-primary'} disabled={busy} onClick={() => void openPhone()}>{busy ? 'Aguarde…' : 'Tirar pelo celular'}</button> : null;

  return (
    <div className="kc">
      <ol className="kc-steps">
        {items.map((i, n) => (
          <li key={i.kind} className={`${states[i.kind]}${i.kind === step ? ' now' : ''}`}>
            <button type="button" onClick={() => go(i.kind)} disabled={busy || states[i.kind] === 'approved'} aria-current={i.kind === step ? 'step' : undefined}>
              <i aria-hidden>{isSent(states[i.kind]) ? '✓' : states[i.kind] === 'rejected' ? '!' : n + 1}</i>
              <span><b>{guideOf(i.kind).short}</b><small>{STATE_TEXT[states[i.kind]]}</small></span>
            </button>
          </li>
        ))}
      </ol>

      <section className="kc-stage" aria-live="polite">
        {phone ? (
          <div className="kc-phone">
            <div className="kc-qr" dangerouslySetInnerHTML={{ __html: phone.svg }} />
            <div>
              <h3>Aponte a câmera do celular</h3>
              <p>Leia o QR Code e tire as fotos por lá. Os passos ao lado se completam sozinhos quando cada foto chegar.</p>
              <p className="kc-wait"><i />Esperando as fotos. Falta {items.filter((i) => !isSent(states[i.kind])).map((i) => guideOf(i.kind).short.toLowerCase()).join(', ')}.</p>
              <p className="small">Vale até {new Date(phone.expiresAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} e só serve para enviar os documentos. Não mostre a ninguém.</p>
              <button type="button" className="btn-sm" onClick={() => setPhone(null)}>Voltar</button>
            </div>
          </div>
        ) : !step ? (
          <div className="kc-done">
            <span className="kc-seal" aria-hidden>✓</span>
            <h3>{token ? 'Fotos enviadas' : 'Documentos prontos'}</h3>
            <p>{token ? 'Pode voltar para o computador e enviar o cadastro para análise.' : dataDone ? 'Confira se está tudo certo e envie para a equipe analisar. Para trocar uma foto, toque no passo.' : 'Agora complete seus dados e endereço para enviar o cadastro.'}</p>
            {submit && dataDone ? <form action={submit}><SubmitButton pendingLabel="Enviando…">Enviar para análise</SubmitButton></form> : submit ? <a className="btn btn-primary" href="#dados">Completar meus dados</a> : null}
          </div>
        ) : shot ? (
          <div className="kc-review">
            {shot.url ? <img src={shot.url} alt={`Prévia: ${guide!.title}`} /> : <div className="kc-pdf"><b>PDF</b><span>{shot.name}</span></div>}
            <h3>{shot.url ? 'Dá para ler tudo?' : 'É este arquivo?'}</h3>
            {shot.issues.length ? <ul className="kc-issues">{shot.issues.map((i) => <li key={i}>{ISSUE_TEXT[i]}</li>)}</ul> : <p>{!shot.url ? 'Confira o nome do arquivo antes de enviar.' : step === 'selfie_documento' ? 'Confira se o rosto e o documento aparecem nítidos.' : 'Confira se os dados estão nítidos e se nada foi cortado.'}</p>}
            <div className="kc-actions">
              <button type="button" className="btn-primary" disabled={busy} onClick={() => void send()}>{busy ? 'Enviando…' : shot.url ? 'Usar esta foto' : 'Usar este arquivo'}</button>
              <button type="button" disabled={busy} onClick={() => setShot(null)}>{shot.url ? 'Fazer outra' : 'Trocar'}</button>
            </div>
          </div>
        ) : (
          <div className="kc-intro" key={step}>
            <Sketch kind={step} />
            <div>
              <h3>{guide!.title}</h3>
              {note ? <p className="kc-note">A equipe pediu para refazer: {note}</p> : null}
              <ul>{guide!.tips.map((t) => <li key={t}>{t}</li>)}</ul>
              <div className="kc-actions">{paper ? [pick, qr, cam] : touch ? [cam, pick] : [qr, cam, pick]}</div>
            </div>
          </div>
        )}
        {error ? <p className="kc-error" role="alert">{error}</p> : null}
      </section>

      <input ref={file} type="file" hidden accept="image/*,application/pdf" onChange={(e) => void onPick(e)} aria-label="Escolher arquivo do documento" />
      {camera && step ? <Camera kind={step} onShot={(b, i) => show(b, 'foto.jpg', i)} onClose={() => setCamera(false)} onFail={(t) => { setCamera(false); setError(t); }} /> : null}
    </div>
  );
}
