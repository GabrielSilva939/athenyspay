'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

/** `other`: a foto é de outra variação, não da que está no pedido (ex.: "Cor Musgo"). */
export type GalleryPhoto = { src: string; other: string | null };

/**
 * Fotos do pedido, com as miniaturas embaixo: toque nelas, deslize com o dedo ou use as setas.
 * Serve só para olhar. A cor e o tamanho do pedido continuam os que vieram da loja.
 */
export function Gallery({ photos, title, chosen, children }: { photos: GalleryPhoto[]; title: string; chosen: string; children: ReactNode }) {
  const track = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const many = photos.length > 1;
  const other = photos[at]?.other ?? null;

  function go(i: number) {
    const el = track.current;
    if (el) el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' });
  }

  // A miniatura da vez fica sempre à vista, sem mexer na rolagem da página.
  useEffect(() => {
    const el = strip.current;
    const thumb = el?.children[at] as HTMLElement | undefined;
    if (el && thumb) el.scrollTo({ left: thumb.offsetLeft - (el.clientWidth - thumb.clientWidth) / 2, behavior: 'smooth' });
  }, [at]);

  return (
    <>
      <div className="px-poster">
        {photos.length ? (
          <div className="px-stage">
            <div
              className="px-track"
              ref={track}
              tabIndex={many ? 0 : undefined}
              role={many ? 'group' : undefined}
              aria-label={many ? `Fotos de ${title}` : undefined}
              onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}
            >
              {photos.map((p, i) => (
                <span key={p.src} className={i === at ? 'on' : ''}><img src={p.src} alt={many ? `${title}, foto ${i + 1} de ${photos.length}` : title} loading={i ? 'lazy' : 'eager'} draggable={false} /></span>
              ))}
            </div>
            {many ? (
              <>
                <button type="button" className="px-arrow prev" aria-label="Foto anterior" disabled={at === 0} onClick={() => go(at - 1)}>‹</button>
                <button type="button" className="px-arrow next" aria-label="Próxima foto" disabled={at >= photos.length - 1} onClick={() => go(at + 1)}>›</button>
                <span className="px-count" aria-hidden="true">{at + 1}/{photos.length}</span>
              </>
            ) : null}
          </div>
        ) : <div className="px-photo-empty" aria-hidden="true">{title.slice(0, 1).toUpperCase()}</div>}
        {children}
        {other ? <p className="px-other" role="status">{other}. Seu pedido: {chosen}</p> : null}
      </div>
      {many ? (
        <div className="px-thumbs" ref={strip} role="group" aria-label="Ver outras fotos">
          {photos.map((p, i) => (
            <button key={p.src} type="button" aria-label={p.other ? `Ver ${p.other}` : `Ver foto ${i + 1}`} aria-current={i === at} onClick={() => go(i)}><img src={p.src} alt="" draggable={false} /></button>
          ))}
        </div>
      ) : null}
    </>
  );
}
