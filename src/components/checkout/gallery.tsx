'use client';

import { useRef, useState } from 'react';

/** Fotos do pedido: desliza com o dedo no celular e tem setas no computador. A foto da vez se aproxima devagar. */
export function Gallery({ photos, title }: { photos: string[]; title: string }) {
  const track = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);

  function go(i: number) {
    const el = track.current;
    if (el) el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' });
  }

  if (!photos.length) return <div className="px-photo-empty" aria-hidden="true">{title.slice(0, 1).toUpperCase()}</div>;
  const many = photos.length > 1;
  return (
    <div className="px-stage">
      <div
        className="px-track"
        ref={track}
        tabIndex={many ? 0 : undefined}
        role={many ? 'group' : undefined}
        aria-label={many ? `Fotos de ${title}` : undefined}
        onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}
      >
        {photos.map((src, i) => (
          <span key={src} className={i === at ? 'on' : ''}><img src={src} alt={many ? `${title}, foto ${i + 1} de ${photos.length}` : title} loading={i ? 'lazy' : 'eager'} draggable={false} /></span>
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
  );
}
