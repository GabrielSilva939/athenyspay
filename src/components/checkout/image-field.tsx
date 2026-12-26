'use client';

import { useRef, useState } from 'react';
import { prepareImage } from '../prepare-image';

export type UploadImage = (dataUrl: string) => Promise<{ ok: true; url: string } | { ok: false; error: string }>;

/** Campo de imagem: enviar do aparelho (clicando ou arrastando), trocar, tirar ou colar um endereço. */
export function ImageField({ label, hint, value, onChange, upload, wide = false, fallback, disabled = false }: {
  label: string;
  hint: string;
  value: string;
  onChange: (url: string) => void;
  upload: UploadImage;
  wide?: boolean;
  /** Imagem mostrada quando o campo está vazio (a do produto, por exemplo). */
  fallback?: string | null;
  disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState('');
  const [link, setLink] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const shown = value || fallback || '';

  async function load(file: File | undefined) {
    if (!file || busy || disabled) return;
    setError('');
    setBusy(true);
    try {
      const r = await upload(await prepareImage(file, { max: wide ? 1600 : 1000, keepAlpha: true }));
      if (r.ok) {
        onChange(r.url);
        setLink(null);
      } else setError(r.error);
    } catch (err) {
      setError(err instanceof Error && /imagem/i.test(err.message) ? err.message : 'Não deu para enviar. Tente de novo.');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }
  function applyLink() {
    const url = (link ?? '').trim();
    if (!/^https:\/\/\S+\.\S+/.test(url)) return setError('Cole um endereço de imagem começando com https://');
    setError('');
    onChange(url);
    setLink(null);
  }

  return (
    <div className="ed-field">
      <span>{label}</span>
      <div className={`if${wide ? ' wide' : ''}`}>
        <button
          type="button"
          className={`if-drop${drag ? ' drag' : ''}${shown ? ' has' : ''}`}
          disabled={busy || disabled}
          onClick={() => input.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); void load(e.dataTransfer.files?.[0]); }}
          aria-label={`${label}: ${shown ? 'trocar imagem' : 'escolher imagem'}`}
        >
          {shown ? <img src={shown} alt="" /> : <b aria-hidden="true">+</b>}
        </button>
        <div className="if-side">
          <small>{hint}</small>
          <div className="row">
            <button type="button" className="btn btn-sm" disabled={busy || disabled} onClick={() => input.current?.click()}>{busy ? 'Enviando…' : shown ? 'Trocar imagem' : 'Escolher imagem'}</button>
            {value ? <button type="button" className="ed-link" disabled={busy || disabled} onClick={() => { setError(''); onChange(''); }}>Tirar</button> : null}
            {link === null ? <button type="button" className="ed-link plain" disabled={busy || disabled} onClick={() => setLink('')}>Usar um link</button> : null}
          </div>
        </div>
      </div>
      {link !== null ? (
        <div className="if-link">
          <input
            type="url"
            autoFocus
            maxLength={500}
            value={link}
            placeholder="https://…/imagem.jpg"
            aria-label={`Link da imagem: ${label}`}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); applyLink(); } }}
          />
          <button type="button" className="btn btn-sm" onClick={applyLink}>Usar</button>
          <button type="button" className="ed-link plain" onClick={() => { setLink(null); setError(''); }}>Cancelar</button>
        </div>
      ) : null}
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => void load(e.target.files?.[0])} />
      {error ? <small className="lk-err" role="alert">{error}</small> : null}
    </div>
  );
}
