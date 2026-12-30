'use client';

import { useState } from 'react';
import { addMaterialAction } from '@/app/dashboard/produtos/[id]/membros/actions';
import { Seg } from '@/components/seg';
import { SubmitButton } from '../client-ui';

const MAX_MB = 3;

/** Novo material da aula: um arquivo pequeno ou um link. */
export function MaterialForm({ productId, lessonId }: { productId: string; lessonId: string }) {
  const [kind, setKind] = useState<'file' | 'link'>('file');
  const [error, setError] = useState('');
  return (
    <form action={addMaterialAction} className="ma-material">
      <input type="hidden" name="productId" value={productId} />
      <input type="hidden" name="lessonId" value={lessonId} />
      <Seg className="ed-chips" role="group" aria-label="Tipo de material">
        <button type="button" className={kind === 'file' ? 'on' : ''} aria-pressed={kind === 'file'} onClick={() => setKind('file')}>Arquivo</button>
        <button type="button" className={kind === 'link' ? 'on' : ''} aria-pressed={kind === 'link'} onClick={() => setKind('link')}>Link</button>
      </Seg>
      <label>Nome<input name="title" maxLength={120} placeholder="Ex.: Apostila da aula" /></label>
      {kind === 'file' ? (
        <label key="file" className="sw-prev">
          Arquivo de até {MAX_MB} MB (PDF, ZIP, EPUB, Word, Excel, PowerPoint, JPG ou PNG)
          <input
            name="file"
            type="file"
            required
            accept=".pdf,.zip,.epub,.docx,.xlsx,.pptx,.jpg,.jpeg,.png"
            onChange={(e) => {
              const tooBig = (e.target.files?.[0]?.size ?? 0) > MAX_MB * 1024 * 1024;
              setError(tooBig ? `Este arquivo passa de ${MAX_MB} MB. Suba no Google Drive ou Dropbox e use a opção Link.` : '');
              if (tooBig) e.target.value = '';
            }}
          />
        </label>
      ) : (
        <label key="link" className="sw-next">Link<input name="url" type="url" required maxLength={1000} placeholder="https://drive.google.com/..." /></label>
      )}
      {error ? <p className="small" role="alert" style={{ color: 'var(--danger)' }}>{error}</p> : null}
      <SubmitButton className="btn" pendingLabel="Enviando…">Adicionar material</SubmitButton>
    </form>
  );
}
