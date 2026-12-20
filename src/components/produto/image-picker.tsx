'use client';

import { useRef, useState } from 'react';

/**
 * Selecionar ou arrastar a imagem do produto. A imagem é reduzida no navegador (até 1000 px, JPEG)
 * e vai no formulário como data URL no campo oculto "imageData".
 */
export function ImagePicker({ current, allowRemove = false }: { current?: string | null; allowRemove?: boolean }) {
  const [preview, setPreview] = useState<string | null>(current ?? null);
  const [data, setData] = useState('');
  const [removed, setRemoved] = useState(false);
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function load(file: File | undefined) {
    setError(null);
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      setError('Use uma imagem JPG, PNG ou WebP.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('Imagem acima de 10 MB.');
      return;
    }
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise<void>((res, rej) => {
        img.onload = () => res();
        img.onerror = () => rej(new Error('load'));
        img.src = url;
      });
      const scale = Math.min(1, 1000 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#0A0A0B';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      let out = canvas.toDataURL('image/jpeg', 0.85);
      if (out.length > 580_000) out = canvas.toDataURL('image/jpeg', 0.7);
      setData(out);
      setPreview(out);
      setRemoved(false);
    } catch {
      setError('Não foi possível ler esta imagem.');
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  return (
    <div>
      <input type="hidden" name="imageData" value={data} />
      {removed ? <input type="hidden" name="removeImage" value="on" /> : null}
      <div
        className={`img-drop${drag ? ' drag' : ''}${preview ? ' has' : ''}`}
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
          <img src={preview} alt="Imagem do produto" />
        ) : (
          <div className="img-drop-empty">
            <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <path d="M4 16l4.5-4.5a2 2 0 0 1 2.8 0L16 16M14 14l1.5-1.5a2 2 0 0 1 2.8 0L20 14M4 4h16v16H4zM16 3v4M14 5h4" />
            </svg>
            <strong>Selecione ou arraste a imagem</strong>
            <span>JPG, PNG ou WebP · quadrada fica melhor</span>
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
