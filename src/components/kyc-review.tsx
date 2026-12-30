'use client';

import { useState } from 'react';
import { SubmitButton } from './client-ui';

export interface ReviewDoc { id: string; label: string; state: string; pdf: boolean; sentAt: string; note: string | null }

const REASONS = ['Foto escura ou tremida', 'Documento cortado', 'Reflexo cobre os dados', 'Selfie sem o rosto ou o documento visível', 'Dados diferentes do cadastro', 'Documento vencido'];

/** Conferência do cadastro: a foto grande de um lado, os dados informados do outro. */
export function KycReview({ merchantId, docs, data, review }: { merchantId: string; docs: ReviewDoc[]; data: string[][]; review: (fd: FormData) => Promise<void> }) {
  const [at, setAt] = useState(() => Math.max(0, docs.findIndex((d) => d.state === 'pending')));
  const [zoom, setZoom] = useState(false);
  const [turn, setTurn] = useState(0);
  const [why, setWhy] = useState('');
  const doc = docs[at];
  if (!doc) return null;
  const src = `/api/internal/kyc/${doc.id}`;
  const hidden = (op: string) => <><input type="hidden" name="merchant_id" value={merchantId} /><input type="hidden" name="file_id" value={doc.id} /><input type="hidden" name="op" value={op} /></>;
  return (
    <div className="kr">
      <div>
        <div className="kr-tabs" role="tablist" aria-label="Documentos">
          {docs.map((d, i) => <button key={d.id} type="button" role="tab" aria-selected={i === at} className={d.state} onClick={() => { setAt(i); setZoom(false); setTurn(0); setWhy(''); }}><i aria-hidden />{d.label}</button>)}
        </div>
        {doc.pdf ? <div className="kr-view" style={{ cursor: 'default' }}><a className="btn" href={src} target="_blank" rel="noopener">Abrir o PDF</a></div> : (
          <button type="button" className={`kr-view${zoom ? ' zoom' : ''}`} onClick={() => setZoom(!zoom)} aria-label={zoom ? 'Reduzir a foto' : 'Ampliar a foto'}>
            <img key={doc.id} src={src} alt={doc.label} style={{ rotate: `${turn}deg` }} />
          </button>
        )}
        <div className="kr-tools">
          <span>Enviado em {doc.sentAt}</span>
          {doc.pdf ? null : <span className="row"><button type="button" className="btn-sm" onClick={() => setTurn(turn + 90)}>Girar</button><a className="btn btn-sm" href={src} target="_blank" rel="noopener">Abrir em outra aba</a></span>}
        </div>
      </div>
      <div>
        <dl>{data.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        {doc.state === 'pending' ? (
          <div key={doc.id}>
            <form action={review}>{hidden('approve')}<SubmitButton className="btn-sm" pendingLabel="Aprovando…">Aprovar só esta foto</SubmitButton></form>
            <details className="kr-no">
              <summary>Pedir para refazer esta foto</summary>
              <div className="kr-why">{REASONS.map((r) => <button key={r} type="button" onClick={() => setWhy(r)}>{r}</button>)}</div>
              <form action={review} className="row">{hidden('reject')}<input name="note" required minLength={3} maxLength={300} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Motivo que o seller vai ler" aria-label="Motivo que o seller vai ler" /><SubmitButton className="btn-sm btn-danger" pendingLabel="Enviando…">Pedir nova foto</SubmitButton></form>
            </details>
          </div>
        ) : <p className="small">{doc.state === 'approved' ? 'Esta foto já foi aprovada.' : `Pedimos uma nova foto${doc.note ? `: ${doc.note}` : '.'}`}</p>}
      </div>
    </div>
  );
}
