'use client';

import { useState, type ChangeEvent } from 'react';

const MAX_BYTES = 1024 * 1024; // mesmo limite do servidor

export interface DocumentRow {
  kind: string;
  label: string;
  hint: string;
  state: 'missing' | 'pending' | 'approved' | 'rejected';
  fileName: string | null;
  reviewNote: string | null;
}

/** Reduz uma foto (celular costuma ter 3 a 8 MB) até caber no limite. PDFs passam sem alteração. */
async function shrinkImage(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('imagem inválida'));
      el.src = url;
    });
    let longest = 1800;
    for (let attempt = 0; attempt < 4; attempt++) {
      const scale = Math.min(1, longest / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('sem canvas');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.85, 0.7, 0.55]) {
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
        if (blob && blob.size <= MAX_BYTES) return blob;
      }
      longest = Math.round(longest * 0.75);
    }
    throw new Error('não coube');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Todos os documentos num só formulário. Cada item só recebe o arquivo; quem envia é o botão final,
 * que manda os arquivos escolhidos e o cadastro para análise de uma vez.
 * No celular, o campo sem `capture` abre o menu: galeria, arquivos ou câmera.
 */
export function DocumentsForm({
  action,
  items,
  dataDone,
}: {
  action: (fd: FormData) => void | Promise<void>;
  items: DocumentRow[];
  dataDone: boolean;
}) {
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const docsReady = items.every((i) => i.state === 'approved' || i.state === 'pending' || Boolean(picked[i.kind]));
  const ready = dataDone && docsReady && busy === null;
  const hint = !dataDone
    ? 'Complete os dados e o endereço acima para liberar o envio.'
    : !docsReady
      ? 'Escolha um arquivo em cada documento que falta para liberar o envio.'
      : 'Tudo pronto. Ao enviar, o cadastro vai para análise.';

  async function onPick(kind: string, e: ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) {
      setPicked((p) => ({ ...p, [kind]: '' }));
      return;
    }
    if (!file.type.startsWith('image/') || file.size <= MAX_BYTES) {
      if (file.size > MAX_BYTES) {
        input.value = '';
        setPicked((p) => ({ ...p, [kind]: '' }));
        setBusy(null);
        alert('Este PDF passa de 1 MB. Comprima o arquivo ou envie uma foto.');
        return;
      }
      setPicked((p) => ({ ...p, [kind]: file.name }));
      return;
    }
    setBusy(kind);
    try {
      const blob = await shrinkImage(file);
      const dt = new DataTransfer();
      dt.items.add(new File([blob], 'foto.jpg', { type: 'image/jpeg' }));
      input.files = dt.files;
      setPicked((p) => ({ ...p, [kind]: `${file.name} (reduzida)` }));
    } catch {
      input.value = '';
      setPicked((p) => ({ ...p, [kind]: '' }));
      alert('Não consegui reduzir esta foto. Envie uma imagem menor ou um PDF de até 1 MB.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <form action={action} encType="multipart/form-data">
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Documento</th>
              <th>Situação</th>
              <th>Arquivo</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const canPick = item.state !== 'approved';
              return (
                <tr key={item.kind}>
                  <td>
                    <b>{item.label}</b>
                    <div className="small muted">{item.hint}</div>
                    {item.fileName ? <div className="small muted">Enviado: {item.fileName}</div> : null}
                    {item.reviewNote ? <div className="small">Motivo: {item.reviewNote}</div> : null}
                  </td>
                  <td>
                    <span className={`badge ${item.state === 'approved' ? 'badge-success' : item.state === 'rejected' ? 'badge-danger' : item.state === 'pending' ? 'badge-warn' : ''}`}>
                      {item.state === 'missing' ? 'Não enviado' : item.state === 'pending' ? 'Enviado' : item.state === 'approved' ? 'Aprovado' : 'Rejeitado'}
                    </span>
                  </td>
                  <td>
                    {canPick ? (
                      <div style={{ display: 'grid', gap: 6 }}>
                        <input
                          name={`file_${item.kind}`}
                          type="file"
                          accept="image/*,application/pdf"
                          onChange={(e) => void onPick(item.kind, e)}
                          style={{ maxWidth: '100%' }}
                        />
                        {busy === item.kind ? <span className="small muted">Reduzindo a foto...</span> : null}
                        {picked[item.kind] ? <span className="small">Escolhido: {picked[item.kind]}</span> : null}
                      </div>
                    ) : (
                      <span className="small muted">Aprovado</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div style={{ marginTop: 18, display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start' }}>
        <button className="btn-primary" type="submit" disabled={!ready}>Salvar e enviar para análise</button>
        <span className="small muted">{hint}</span>
      </div>
    </form>
  );
}
