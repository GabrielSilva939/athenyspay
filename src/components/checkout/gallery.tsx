'use client';

import { useEffect, useRef, useState } from 'react';

/** Fotos do produto: desliza com o dedo no celular, setas e miniaturas no computador. `focus` leva até uma foto (a da cor escolhida). */
export function Gallery({ photos, title, focus }: { photos: string[]; title: string; focus: string | null }) {
  const track = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);

  function go(i: number) {
    const el = track.current;
    if (el) el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' });
  }
  useEffect(() => {
    const i = focus ? photos.indexOf(focus) : -1;
    if (i >= 0) go(i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);

  if (!photos.length) return <div className="px-photo-empty" aria-hidden="true">{title.slice(0, 1).toUpperCase()}</div>;
  const many = photos.length > 1;
  return (
    <div className="px-gallery">
      <div className="px-stage">
        <div
          className="px-track"
          ref={track}
          tabIndex={many ? 0 : undefined}
          role={many ? 'group' : undefined}
          aria-label={many ? `Fotos de ${title}` : undefined}
          onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}
        >
          {photos.map((src, i) => <img key={src} src={src} alt={many ? `${title}, foto ${i + 1} de ${photos.length}` : title} loading={i ? 'lazy' : 'eager'} draggable={false} />)}
        </div>
        {many ? (
          <>
            <button type="button" className="px-arrow prev" aria-label="Foto anterior" disabled={at === 0} onClick={() => go(at - 1)}>‹</button>
            <button type="button" className="px-arrow next" aria-label="Próxima foto" disabled={at >= photos.length - 1} onClick={() => go(at + 1)}>›</button>
            <span className="px-count" aria-hidden="true">{at + 1}/{photos.length}</span>
          </>
        ) : null}
      </div>
      {many ? (
        <div className="px-thumbs">
          {photos.map((src, i) => (
            <button key={src} type="button" className={i === at ? 'on' : ''} aria-label={`Ver foto ${i + 1}`} aria-current={i === at} onClick={() => go(i)}><img src={src} alt="" loading="lazy" /></button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
