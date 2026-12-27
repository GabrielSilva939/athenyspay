'use client';

import { useRef, useState } from 'react';
import type { PhotosResult } from '@/app/dashboard/produtos/[id]/physical-actions';
import type { PhotoRow } from '@/lib/domain/physical';
import { prepareImage } from '../prepare-image';

/** Fotos do produto físico. Cada mudança é salva na hora; a primeira foto é a capa. */
export function PhotoManager({ initial, max, add, remove, order }: {
  initial: PhotoRow[];
  max: number;
  add: (dataUrl: string) => Promise<PhotosResult>;
  remove: (id: string) => Promise<PhotosResult>;
  order: (ids: string[]) => Promise<PhotosResult>;
}) {
  const [photos, setPhotos] = useState(initial);
  const [busy, setBusy] = useState('');
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const room = max - photos.length;

  async function run(label: string, task: () => Promise<PhotosResult>): Promise<boolean> {
    setBusy(label);
    try {
      const r = await task();
      if (r.ok) setPhotos(r.photos);
      else setError(r.error);
      return r.ok;
    } catch (err) {
      setError(err instanceof Error && /imagem/i.test(err.message) ? err.message : 'Não deu para salvar. Tente de novo.');
      return false;
    } finally {
      setBusy('');
    }
  }

  async function load(files: FileList | null | undefined) {
    const list = [...(files ?? [])];
    if (!list.length || busy) return;
    setError('');
    // Uma por vez, para manter a ordem em que foram escolhidas.
    for (const [i, file] of list.slice(0, room).entries()) {
      if (!(await run(`Enviando ${i + 1} de ${Math.min(list.length, room)}…`, async () => add(await prepareImage(file, { max: 1200, keepAlpha: true }))))) break;
    }
    if (list.length > room) setError(`Cabem ${max} fotos por produto. As que passaram disso ficaram de fora.`);
    if (input.current) input.current.value = '';
  }

  function move(i: number, to: number) {
    setError('');
    const before = photos;
    const next = [...photos];
    next.splice(to, 0, ...next.splice(i, 1));
    setPhotos(next);
    void run('Salvando a ordem…', () => order(next.map((p) => p.id))).then((ok) => { if (!ok) setPhotos(before); });
  }

  return (
    <div className="ph">
      <ul className="ph-grid">
        {photos.map((p, i) => (
          <li key={p.id}>
            <div><img src={p.url} alt={`Foto ${i + 1}`} />{i === 0 ? <span>Capa</span> : null}</div>
            <div className="ph-acts">
              <button type="button" aria-label={`Mover a foto ${i + 1} para antes`} disabled={!!busy || i === 0} onClick={() => move(i, i - 1)}>‹</button>
              {i > 0 ? <button type="button" className="txt" disabled={!!busy} onClick={() => move(i, 0)}>Pôr na capa</button> : <span />}
              <button type="button" aria-label={`Mover a foto ${i + 1} para depois`} disabled={!!busy || i === photos.length - 1} onClick={() => move(i, i + 1)}>›</button>
            </div>
            <button type="button" className="ph-del" aria-label={`Tirar a foto ${i + 1}`} title="Tirar" disabled={!!busy} onClick={() => { setError(''); void run('Tirando…', () => remove(p.id)); }}>×</button>
          </li>
        ))}
        {room > 0 ? (
          <li>
            <button
              type="button"
              className={`ph-add${drag ? ' drag' : ''}`}
              disabled={!!busy}
              onClick={() => input.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); void load(e.dataTransfer.files); }}
            >
              <b aria-hidden="true">+</b>
              {photos.length ? 'Adicionar' : 'Escolher fotos'}
            </button>
          </li>
        ) : null}
      </ul>
      <p className="small muted" role="status">{busy || `${photos.length} de ${max} fotos. Quadradas ficam melhor. Tudo é salvo na hora.`}</p>
      {error ? <p className="lk-err" role="alert">{error}</p> : null}
      <input ref={input} type="file" multiple accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => void load(e.target.files)} />
    </div>
  );
}
