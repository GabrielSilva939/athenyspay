'use client';

import { useRef, useState } from 'react';
import { prepareImage } from './prepare-image';

/** Foto opcional num formulário comum. Vai reduzida no campo oculto "imageData". */
export function PhotoInput() {
  const [data, setData] = useState('');
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  async function load(file: File | undefined) {
    if (!file) return;
    setError('');
    try {
      setData(await prepareImage(file, { keepAlpha: true }));
    } catch (err) {
      setError((err as Error).message);
    }
    if (input.current) input.current.value = '';
  }
  return (
    <div className="ed-field">
      <span>Foto do produto (opcional)</span>
      <input type="hidden" name="imageData" value={data} />
      <div className="if">
        <button type="button" className={`if-drop${data ? ' has' : ''}`} onClick={() => input.current?.click()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void load(e.dataTransfer.files?.[0]); }} aria-label={data ? 'Trocar foto' : 'Escolher foto'}>
          {data ? <img src={data} alt="" /> : <b aria-hidden="true">+</b>}
        </button>
        <div className="if-side">
          <small>Aparece no checkout. Quadrada fica melhor.</small>
          <div className="row">
            <button type="button" className="btn btn-sm" onClick={() => input.current?.click()}>{data ? 'Trocar foto' : 'Escolher foto'}</button>
            {data ? <button type="button" className="ed-link" onClick={() => setData('')}>Tirar</button> : null}
          </div>
        </div>
      </div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => void load(e.target.files?.[0])} />
      {error ? <small className="lk-err" role="alert">{error}</small> : null}
    </div>
  );
}
