'use client';

import { useRef, useState } from 'react';
import { prepareImage } from '../prepare-image';

/**
 * Selecionar ou arrastar a imagem do produto. A imagem é reduzida no navegador (até 1000 px, JPEG)
 * e vai no formulário como data URL no campo oculto "imageData".
 */
export function ImagePicker({ current, allowRemove = false, alt = 'Imagem do produto', hint = 'quadrada fica melhor', ratio, max, keepAlpha = false, onPreview }: {
  current?: string | null;
  allowRemove?: boolean;
  alt?: string;
  hint?: string;
  /** Proporção da área, como "16 / 9". Sem ela, quadrada. */
  ratio?: string;
  /** Maior lado da imagem enviada, em pixels. */
  max?: number;
  /** Guarda o fundo transparente e mostra a imagem inteira, sem cortar (logo). */
  keepAlpha?: boolean;
  /** Avisa qual imagem está à mostra, para uma prévia ao lado. */
  onPreview?: (src: string | null) => void;
}) {
  const [preview, setPreview] = useState<string | null>(current ?? null);
  const [data, setData] = useState('');
  const [removed, setRemoved] = useState(false);
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function load(file: File | undefined) {
    setError(null);
    if (!file) return;
    try {
      const out = await prepareImage(file, { max, keepAlpha });
      setData(out);
      setPreview(out);
      onPreview?.(out);
      setRemoved(false);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div>
      <input type="hidden" name="imageData" value={data} />
      {removed ? <input type="hidden" name="removeImage" value="on" /> : null}
      <div
        className={`img-drop${drag ? ' drag' : ''}${preview ? ' has' : ''}${keepAlpha ? ' whole' : ''}`}
        style={ratio ? { aspectRatio: ratio } : undefined}
        role="button"
        tabIndex={0}
        onClick={() => input.current?.click()}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          void load(e.dataTransfer.files?.[0]);
        }}
      >
        {preview ? (
          <img src={preview} alt={alt} />
        ) : (
          <div className="img-drop-empty">
            <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <path d="M4 16l4.5-4.5a2 2 0 0 1 2.8 0L16 16M14 14l1.5-1.5a2 2 0 0 1 2.8 0L20 14M4 4h16v16H4zM16 3v4M14 5h4" />
            </svg>
            <strong>Selecione ou arraste a imagem</strong>
            <span>JPG, PNG ou WebP · {hint}</span>
          </div>
        )}
      </div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => void load(e.target.files?.[0])} />
      {preview ? (
        <div className="row" style={{ marginTop: 10 }}>
          <button type="button" className="btn-sm" onClick={() => input.current?.click()}>Trocar imagem</button>
          {allowRemove || data ? (
            <button
              type="button"
              className="btn-sm btn-danger"
              onClick={() => {
                setPreview(null);
                onPreview?.(null);
                setData('');
                setRemoved(!!current);
              }}
            >
              Excluir
            </button>
          ) : null}
        </div>
      ) : null}
      {error ? <p className="small" style={{ color: 'var(--danger)', marginTop: 8 }}>{error}</p> : null}
    </div>
  );
}

/** Contador de caracteres para a descrição curta (como na Cakto: 100 caracteres). */
export function CountedTextarea({ name, max, defaultValue = '', placeholder }: { name: string; max: number; defaultValue?: string; placeholder?: string }) {
  const [v, setV] = useState(defaultValue);
  return (
    <>
      <textarea name={name} maxLength={max} value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} />
      <span className="small muted" style={{ display: 'block', textAlign: 'right', marginTop: 4 }}>{v.length}/{max} caracteres</span>
    </>
  );
}
