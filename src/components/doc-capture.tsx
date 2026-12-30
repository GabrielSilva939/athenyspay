'use client';

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { findFace, readyForFaces } from '@/lib/face';
import { fileToPhoto, ISSUE_TEXT, PHOTO_MAX_BYTES, type PhotoIssue } from '@/lib/photo';
import type { PhoneLink } from '@/app/dashboard/cadastro/kyc-actions';
import { SubmitButton } from './client-ui';
import { DocArt } from './doc-art';
import { DocCamera } from './doc-camera';

export type DocState = 'missing' | 'pending' | 'approved' | 'rejected';
export interface CaptureItem { kind: string; state: DocState; reviewNote: string | null }

const GUIDE: Record<string, { short: string; title: string; frame: string; tips: string[] }> = {
  contrato_social: { short: 'Contrato social', title: 'Contrato social ou CCMEI', frame: 'Encaixe a página na moldura', tips: ['O PDF original é a melhor opção', 'Precisa aparecer o CNPJ e o nome dos sócios'] },
  doc_frente: { short: 'Frente', title: 'Frente do documento', frame: 'Encaixe a frente do documento na moldura', tips: ['Serve CNH, RG ou passaporte, fora do plástico', 'Apoie em uma mesa escura e com luz', 'As bordas acendem quando encaixar, e a foto sai sozinha'] },
  doc_verso: { short: 'Verso', title: 'Verso do documento', frame: 'Agora vire e encaixe o verso na moldura', tips: ['Use o mesmo documento da frente', 'No passaporte, repita a página da foto'] },
  selfie_documento: { short: 'Selfie', title: 'Selfie em três momentos', frame: 'Rosto no oval e o documento ao lado', tips: ['De frente, depois virando o rosto, depois com o documento', 'A câmera avisa o que fazer em cada um', 'Sem boné, óculos escuros ou máscara'] },
};
const guideOf = (kind: string) => GUIDE[kind] ?? GUIDE.doc_frente;
const isSent = (s: DocState) => s === 'pending' || s === 'approved';
const STATE_TEXT: Record<DocState, string> = { missing: 'Falta enviar', pending: 'Enviado', approved: 'Aprovado', rejected: 'Refazer' };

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
  /** Miniaturas do que foi enviado agora, neste aparelho. Não são buscadas de volta do servidor. */
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTouch(matchMedia('(pointer: coarse)').matches);
    setCanShoot(Boolean(navigator.mediaDevices?.getUserMedia));
  }, []);
  // O endereço da prévia continua valendo depois do envio, como miniatura do passo.
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);
  // Carrega o leitor de rosto antes de precisar dele: na selfie e para conferir a frente do documento.
  useEffect(() => { if (step === 'doc_frente' || step === 'selfie_documento') void readyForFaces(); }, [step]);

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
    const url = blob.type.startsWith('image/') ? URL.createObjectURL(blob) : null;
    if (url) urls.current.push(url);
    // Rosto tem poucas bordas: na selfie a medida de foco daria alarme falso.
    setShot({ blob, name, issues: step === 'selfie_documento' ? issues.filter((i) => i !== 'tremida') : issues, url });
    // Frente do documento sem o rosto do titular costuma ser o lado errado ou uma foto ruim. É só um aviso.
    if (url && step === 'doc_frente') {
      const img = new Image();
      img.src = url;
      void img.decode().then(() => findFace(img, 416)).then((f) => {
        if (!f) setShot((s) => (s?.url === url ? { ...s, issues: [...s.issues, 'sem_rosto'] } : s));
      }).catch(() => undefined);
    }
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
      setThumbs((t) => ({ ...t, [step]: shot.url ?? '' }));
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
              <i aria-hidden className={i.kind === 'selfie_documento' ? 'face' : i.kind === 'contrato_social' ? 'page' : ''}>
                {thumbs[i.kind] && isSent(states[i.kind]) ? <img src={thumbs[i.kind]} alt="" /> : null}
                <u>{isSent(states[i.kind]) ? '✓' : states[i.kind] === 'rejected' ? '!' : n + 1}</u>
              </i>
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
            <h3>{!shot.url ? 'É este arquivo?' : step === 'selfie_documento' ? 'Ficou nítida?' : 'Dá para ler tudo?'}</h3>
            {shot.issues.length ? <ul className="kc-issues">{shot.issues.map((i) => <li key={i}>{ISSUE_TEXT[i]}</li>)}</ul> : <p>{!shot.url ? 'Confira o nome do arquivo antes de enviar.' : step === 'selfie_documento' ? 'Confira se o rosto e o documento aparecem nítidos.' : 'Confira se os dados estão nítidos e se nada foi cortado.'}</p>}
            <div className="kc-actions">
              <button type="button" className="btn-primary" disabled={busy} onClick={() => void send()}>{busy ? 'Enviando…' : shot.url ? 'Usar esta foto' : 'Usar este arquivo'}</button>
              <button type="button" disabled={busy} onClick={() => setShot(null)}>{shot.url ? 'Fazer outra' : 'Trocar'}</button>
            </div>
          </div>
        ) : (
          <div className="kc-intro" key={step}>
            <DocArt kind={step} />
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
      {camera && step ? <DocCamera kind={step} title={guideOf(step).title} frameText={guideOf(step).frame} onShot={(b, i) => show(b, 'foto.jpg', i)} onClose={() => setCamera(false)} onFail={(t) => { setCamera(false); setError(t); }} /> : null}
    </div>
  );
}
