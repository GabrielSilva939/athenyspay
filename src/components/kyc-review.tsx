'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { findFace } from '@/lib/face';
import { RoutePick } from './hub-routes';
import type { RouteOption } from '@/lib/domain/pix-route';
import { SubmitButton } from './client-ui';

export interface ReviewDoc { id: string; kind: string; label: string; state: string; pdf: boolean; sentAt: string; note: string | null }

type Action = (fd: FormData) => Promise<void>;
type Photos = Record<string, string | null>;

const src = (id: string) => `/api/internal/kyc/${id}`;
const STATE: Record<string, [string, string]> = { pending: ['badge-warn', 'Aguardando análise'], approved: ['badge-success', 'Aprovado'], rejected: ['badge-danger', 'Pedimos outra'] };
const REASONS = ['Foto escura ou tremida', 'Documento cortado', 'Reflexo cobre os dados', 'Selfie sem o rosto ou o documento visível', 'Dados diferentes do documento', 'Documento vencido'];

/** Baixa cada foto uma vez e usa a mesma na lista, na foto grande e na comparação. `null` quando não abriu. */
function usePhotos(ids: string): [Photos, () => void] {
  const [photos, setPhotos] = useState<Photos>({});
  const [round, setRound] = useState(0);
  useEffect(() => {
    let gone = false;
    const made: string[] = [];
    setPhotos({});
    for (const id of ids ? ids.split(' ') : []) {
      fetch(src(id), { cache: 'no-store' })
        .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
        .then((b) => {
          if (gone) return;
          const url = URL.createObjectURL(b);
          made.push(url);
          setPhotos((p) => ({ ...p, [id]: url }));
        })
        .catch(() => { if (!gone) setPhotos((p) => ({ ...p, [id]: null })); });
    }
    return () => { gone = true; made.forEach((u) => URL.revokeObjectURL(u)); };
  }, [ids, round]);
  return [photos, useCallback(() => setRound((n) => n + 1), [])];
}

/** Recorta o rosto do documento e o da selfie e põe lado a lado. Só facilita a comparação: quem decide é a pessoa. */
function Faces({ doc, selfie }: { doc: string; selfie: string }) {
  const left = useRef<HTMLCanvasElement>(null), right = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<'lendo' | 'ok' | 'nada'>('lendo');
  useEffect(() => {
    let gone = false;
    const crop = async (url: string, out: HTMLCanvasElement | null) => {
      const img = new Image();
      img.src = url;
      await img.decode();
      const f = await findFace(img, 608, true);
      if (!f || !out) return false;
      const size = Math.min(Math.max(f.w, f.h) * 1.5, img.naturalWidth, img.naturalHeight);
      const inside = (v: number, max: number) => Math.max(0, Math.min(max - size, v));
      out.getContext('2d')!.drawImage(img, inside(f.x + f.w / 2 - size / 2, img.naturalWidth), inside(f.y + f.h * 0.46 - size / 2, img.naturalHeight), size, size, 0, 0, out.width, out.height);
      return true;
    };
    void Promise.all([crop(doc, left.current), crop(selfie, right.current)])
      .then((found) => { if (!gone) setState(found.every(Boolean) ? 'ok' : 'nada'); }, () => { if (!gone) setState('nada'); });
    return () => { gone = true; };
  }, [doc, selfie]);
  if (state === 'nada') return <p className="small">Não deu para recortar os rostos sozinho. Compare pelas fotos.</p>;
  return (
    <figure className={`kr-faces ${state}`}>
      <div><canvas ref={left} width={360} height={360} /><span>No documento</span></div>
      <div><canvas ref={right} width={360} height={360} /><span>Na selfie</span></div>
      <figcaption>{state === 'ok' ? 'É a mesma pessoa?' : 'Procurando os rostos…'}</figcaption>
    </figure>
  );
}

/** A foto em tela cheia, por cima da página. O voltar do celular fecha a foto e continua no mesmo cadastro. */
function PhotoViewer({ docs, photos, at, onAt, onClose, onRetry }: { docs: ReviewDoc[]; photos: Photos; at: number; onAt: (i: number) => void; onClose: () => void; onRetry: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const [zoom, setZoom] = useState(false);
  const [turn, setTurn] = useState(0);
  const doc = docs[at], photo = photos[doc.id];
  useEffect(() => {
    const dialog = box.current!;
    dialog.showModal();
    history.pushState({ ...history.state, foto: true }, '');
    const back = () => close.current();
    addEventListener('popstate', back);
    return () => { removeEventListener('popstate', back); dialog.close(); };
  }, []);
  const go = useCallback((i: number) => { onAt((i + docs.length) % docs.length); setZoom(false); setTurn(0); }, [docs.length, onAt]);
  const shut = () => { if (history.state?.foto) history.back(); else onClose(); };
  return (
    <dialog ref={box} className="kv" aria-label={doc.label} onCancel={(e) => { e.preventDefault(); shut(); }}
      onKeyDown={(e) => { if (docs.length > 1 && e.key === 'ArrowRight') go(at + 1); if (docs.length > 1 && e.key === 'ArrowLeft') go(at - 1); }}>
      <header>
        <span><b>{doc.label}</b><small>{docs.length > 1 ? `${at + 1} de ${docs.length} · ` : ''}Enviado em {doc.sentAt}</small></span>
        <button type="button" className="btn-sm" onClick={shut} autoFocus>Fechar</button>
      </header>
      <div className={`kv-photo${zoom ? ' zoom' : ''}`} onClick={() => photo && setZoom(!zoom)}>
        {doc.pdf ? <a className="btn" href={src(doc.id)} target="_blank" rel="noopener">Abrir o PDF</a>
          : photo ? <img key={doc.id} src={photo} alt={doc.label} style={{ rotate: `${turn}deg` }} />
          : photo === null ? <p>Não deu para abrir a foto. <button type="button" className="btn-sm" onClick={(e) => { e.stopPropagation(); onRetry(); }}>Tentar de novo</button></p>
          : <p>Abrindo a foto…</p>}
      </div>
      <footer>
        {docs.length > 1 ? <button type="button" className="btn-sm" onClick={() => go(at - 1)}>Anterior</button> : <span />}
        {doc.pdf ? null : <span className="row"><button type="button" className="btn-sm btn-quiet" onClick={() => setTurn(turn + 90)}>Girar</button><button type="button" className="btn-sm" onClick={() => setZoom(!zoom)}>{zoom ? 'Reduzir' : 'Ampliar'}</button></span>}
        {docs.length > 1 ? <button type="button" className="btn-sm" onClick={() => go(at + 1)}>Próxima</button> : <span />}
      </footer>
    </dialog>
  );
}

/** Documentos de um seller que não está na fila: a foto só é baixada quando alguém abre. */
export function KycDocs({ docs, missing }: { docs: ReviewDoc[]; missing: { kind: string; label: string; required: boolean }[] }) {
  const [at, setAt] = useState<number | null>(null);
  const [photos, retry] = usePhotos(at === null ? '' : docs.filter((d) => !d.pdf).map((d) => d.id).join(' '));
  return (
    <>
      {docs.map((d, i) => (
        <button type="button" className="list-item hub-row kr-open" key={d.id} onClick={() => setAt(i)}>
          <span><b>{d.label}</b><small>Ver {d.pdf ? 'arquivo' : 'foto'}{d.note ? ` · ${d.note}` : ''}</small></span>
          <span className={`badge ${STATE[d.state]?.[0] ?? ''}`}>{STATE[d.state]?.[1] ?? d.state}</span>
        </button>
      ))}
      {missing.map((m) => <div className="list-item hub-row" key={m.kind}><span><b>{m.label}</b><small>{m.required ? 'Obrigatório' : 'Opcional'}</small></span><span className="badge">Não enviado</span></div>)}
      {at === null ? null : <PhotoViewer docs={docs} photos={photos} at={at} onAt={setAt} onClose={() => setAt(null)} onRetry={retry} />}
    </>
  );
}

/** Pedido de correção: marca o que está errado, escolhe o motivo e envia. O seller lê o motivo e manda de novo. */
function FixForm({ merchantId, docs, after, action, onClose }: { merchantId: string; docs: ReviewDoc[]; after: string; action: Action; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [wrong, setWrong] = useState<string[]>([]);
  const [why, setWhy] = useState('');
  useEffect(() => { const d = box.current!; d.showModal(); return () => d.close(); }, []);
  const options = [...docs.filter((d) => d.state === 'pending').map((d) => [d.id, d.label]), ['dados', 'Dados do cadastro']];
  return (
    <dialog ref={box} className="lk-dialog kr-fix" aria-label="Pedir correção" onCancel={onClose} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form action={action}>
        <header><h2>O que precisa corrigir?</h2></header>
        <input type="hidden" name="id" value={merchantId} />
        <input type="hidden" name="after" value={after} />
        {wrong.map((w) => <input key={w} type="hidden" name="wrong" value={w} />)}
        <div className="kr-chips">
          {options.map(([id, label]) => <button key={id} type="button" aria-pressed={wrong.includes(id)} onClick={() => setWrong(wrong.includes(id) ? wrong.filter((w) => w !== id) : [...wrong, id])}>{label}</button>)}
        </div>
        <h3>Por quê?</h3>
        <div className="kr-chips">{REASONS.map((r) => <button key={r} type="button" aria-pressed={why === r} onClick={() => setWhy(r)}>{r}</button>)}</div>
        <input name="note" required minLength={3} maxLength={300} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Ou escreva o motivo" aria-label="Motivo que o seller vai ler" />
        <p className="small">O seller lê esse motivo e envia de novo. Depois o cadastro volta para a fila.</p>
        <div className="row kr-send">
          <button type="button" className="btn-sm" onClick={onClose}>Cancelar</button>
          <SubmitButton className="btn-sm btn-primary" pendingLabel="Enviando…" disabled={!wrong.length || why.trim().length < 3}>Enviar pedido</SubmitButton>
        </div>
      </form>
    </dialog>
  );
}

/** Conferência do cadastro: todas as fotos, os dados e a decisão na mesma tela. */
export function KycReview({ merchantId, name, docs, missing, blank, data, after, routes, approve, fix }: {
  merchantId: string; name: string; docs: ReviewDoc[]; missing: string[]; blank: string[]; data: string[][];
  /** Próximo da fila, para abrir depois da decisão. */
  after: string;
  /** Rotas do Pix que a conta vai poder usar depois de aprovada. `null` sem adquirente configurada. */
  routes: { options: RouteOption[]; granted: string[]; primary: string } | null;
  approve: Action; fix: Action;
}) {
  // Conta ainda sem rota: todas as ligadas já vêm marcadas, para a aprovação não deixar o seller sem Pix por esquecimento.
  const [pix, setPix] = useState(() => ({ granted: routes?.granted.length ? routes.granted : routes?.options.filter((o) => o.on).map((o) => o.provider) ?? [], primary: routes?.primary ?? '' }));
  const [at, setAt] = useState<number | null>(null);
  const [fixing, setFixing] = useState(false);
  const [photos, retry] = usePhotos(docs.filter((d) => !d.pdf).map((d) => d.id).join(' '));
  const photo = (kind: string) => { const d = docs.find((x) => x.kind === kind && !x.pdf); return d ? photos[d.id] : null; };
  const front = photo('doc_frente'), selfie = photo('selfie_documento');
  return (
    <section className="kr">
      <div className="kr-strip">
        {docs.map((d, i) => (
          <button type="button" key={d.id} className="kr-photo" onClick={() => (!d.pdf && photos[d.id] === null ? retry() : setAt(i))}>
            <span className="kr-pic">
              {d.pdf ? <em>Abrir o PDF</em> : photos[d.id] ? <img src={photos[d.id]!} alt="" /> : <em>{photos[d.id] === null ? 'Não abriu. Toque para tentar de novo' : 'Abrindo a foto…'}</em>}
            </span>
            <span className="kr-cap"><b>{d.label}</b>{d.state === 'pending' ? <small>Ampliar</small> : <small className={d.state}>{d.state === 'approved' ? 'Já aprovada' : 'Pedimos outra'}</small>}</span>
          </button>
        ))}
        {missing.map((label) => <div key={label} className="kr-photo"><span className="kr-pic"><em>Ainda não enviou</em></span><span className="kr-cap"><b>{label}</b></span></div>)}
      </div>
      {blank.length ? <p className="kr-warn">Em branco no cadastro: {blank.join(', ')}.</p> : null}
      <div className="kr-check">
        {front && selfie ? <Faces doc={front} selfie={selfie} /> : null}
        <dl>{data.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      </div>
      {routes ? (
        <div className="kr-routes">
          <span><b>Rotas do Pix</b><small>{pix.granted.length ? 'Por onde esta conta vai poder vender' : 'Sem rota, a conta é aprovada mas não gera Pix'}</small></span>
          <div className="rt"><RoutePick form="aprovar" options={routes.options} granted={pix.granted} primary={pix.primary} name={name} onChange={(granted, primary) => setPix({ granted, primary })} /></div>
        </div>
      ) : null}
      <div className="kr-bar">
        <span className={missing.length ? 'wait' : undefined}><b>{name}</b><small>{missing.length ? `Falta enviar: ${missing.join(', ')}` : 'Aprovar libera a conta e aprova as fotos'}</small></span>
        <button type="button" className="btn btn-quiet" onClick={() => setFixing(true)}>Pedir correção</button>
        <form action={approve} id="aprovar">{routes ? <input type="hidden" name="routes_form" value="1" /> : null}<input type="hidden" name="id" value={merchantId} /><input type="hidden" name="after" value={after} /><SubmitButton className="btn-primary" pendingLabel="Aprovando…" disabled={missing.length > 0}>Aprovar</SubmitButton></form>
      </div>
      {at === null ? null : <PhotoViewer docs={docs} photos={photos} at={at} onAt={setAt} onClose={() => setAt(null)} onRetry={retry} />}
      {fixing ? <FixForm merchantId={merchantId} docs={docs} after={after} action={fix} onClose={() => setFixing(false)} /> : null}
    </section>
  );
}
