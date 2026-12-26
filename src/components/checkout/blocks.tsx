'use client';

import { useEffect, useState } from 'react';
import { videoEmbed, type Block, type Row } from '@/lib/checkout-layout';

const SIZE = { sm: 14, md: 18, lg: 26, xl: 36 } as const;

function SealIcon({ kind }: { kind: 'guarantee' | 'secure' | 'privacy' | 'satisfaction' }) {
  const d = {
    guarantee: 'M12 2l2.4 2.1 3.2-.3.9 3.1 2.8 1.6-1.2 3 1.2 3-2.8 1.6-.9 3.1-3.2-.3L12 22l-2.4-2.1-3.2.3-.9-3.1L2.7 15.5l1.2-3-1.2-3 2.8-1.6.9-3.1 3.2.3zM8.5 12l2.3 2.3 4.7-4.6',
    secure: 'M6 10V8a6 6 0 1 1 12 0v2M5 10h14v11H5zM12 14v3',
    privacy: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM9 12l2 2 4-4',
    satisfaction: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01',
  }[kind];
  return (
    <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

function TimerBlock({ b }: { b: Extract<Block, { type: 'timer' }> }) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const key = `ath_tb_${b.id}`;
    let end = 0;
    try {
      end = Number(localStorage.getItem(key)) || 0;
      if (!end || end < Date.now() - 86_400_000) {
        end = Date.now() + b.minutes * 60_000;
        localStorage.setItem(key, String(end));
      }
    } catch {
      end = Date.now() + b.minutes * 60_000;
    }
    const tick = () => setLeft(Math.max(0, Math.round((end - Date.now()) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [b.id, b.minutes]);
  const v = left ?? b.minutes * 60;
  return (
    <div className="bk-timer" style={{ background: b.bg || undefined, color: b.color || undefined }} role="timer">
      <b>{String(Math.floor(v / 60)).padStart(2, '0')}:{String(v % 60).padStart(2, '0')}</b>
      <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2M5 3 2 6M19 3l3 3" /></svg>
      <span>{v > 0 ? b.text || 'Oferta por tempo limitado' : 'A oferta está terminando'}</span>
    </div>
  );
}

export function BlockView({ b }: { b: Block }) {
  switch (b.type) {
    case 'text':
      return (
        <div
          className="bk-text"
          style={{ fontSize: SIZE[b.size], textAlign: b.align, color: b.color || undefined, background: b.bg || undefined, fontWeight: b.bold ? 700 : 400, padding: b.bg ? '14px 18px' : undefined }}
        >
          {b.text.split('\n').map((l, i) => <p key={i}>{l}</p>)}
        </div>
      );
    case 'image': {
      if (!b.url) return <div className="bk-empty">Imagem: escolha um arquivo</div>;
      const img = <img src={b.url} alt="" className={`bk-img${b.rounded ? ' r' : ''}`} />;
      return b.link ? <a href={b.link} target="_blank" rel="noopener noreferrer">{img}</a> : img;
    }
    case 'advantages':
      return (
        <div className="bk-card">
          {b.title ? <strong className="bk-title">{b.title}</strong> : null}
          <ul className="bk-adv">{b.items.map((it, i) => <li key={i}><span aria-hidden="true">✓</span>{it}</li>)}</ul>
        </div>
      );
    case 'seal':
      return (
        <div className="bk-card bk-seal">
          <span className="bk-seal-ic"><SealIcon kind={b.kind} /></span>
          <div><strong>{b.title}</strong>{b.text ? <small>{b.text}</small> : null}</div>
        </div>
      );
    case 'header':
      return (
        <div className="bk-header" style={b.url ? { backgroundImage: `linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.75)), url("${b.url}")` } : undefined}>
          <strong>{b.title}</strong>
          {b.subtitle ? <span>{b.subtitle}</span> : null}
        </div>
      );
    case 'list': {
      const Tag = b.style === 'number' ? 'ol' : 'ul';
      return (
        <div className="bk-card">
          {b.title ? <strong className="bk-title">{b.title}</strong> : null}
          <Tag className={`bk-list ${b.style}`}>{b.items.map((it, i) => <li key={i}>{it}</li>)}</Tag>
        </div>
      );
    }
    case 'timer':
      return <TimerBlock b={b} />;
    case 'testimonial':
      return (
        <figure className="bk-card bk-testi">
          {b.photo ? <img src={b.photo} alt="" /> : <span className="bk-avatar" aria-hidden="true">{b.name.slice(0, 1).toUpperCase()}</span>}
          <blockquote>{b.text}</blockquote>
          <span className="bk-stars" aria-label={`${b.stars} estrelas`}>{'★'.repeat(b.stars)}{'☆'.repeat(5 - b.stars)}</span>
          <figcaption>{b.name}</figcaption>
        </figure>
      );
    case 'video': {
      const v = videoEmbed(b.url || null);
      if (!v) return <div className="bk-empty">Vídeo: cole um link do YouTube, Vimeo ou .mp4</div>;
      return (
        <div className="ck-video" style={{ marginBottom: 0 }}>
          {v.type === 'iframe' ? <iframe src={v.src} title="Vídeo" allow="encrypted-media; picture-in-picture" allowFullScreen /> : <video src={v.src} controls playsInline preload="metadata" />}
        </div>
      );
    }
  }
}

/** Linhas do construtor, antes ou depois do formulário. */
export function RowsView({ rows }: { rows: Row[] }) {
  return (
    <>
      {rows.map((r) =>
        r.kind === 'row' && r.cells.some((c) => c.length) ? (
          <div key={r.id} className={`bk-row c${r.cols}`}>
            {r.cells.map((cell, i) => (
              <div key={i} className="bk-cell">{cell.map((b) => <BlockView key={b.id} b={b} />)}</div>
            ))}
          </div>
        ) : null,
      )}
    </>
  );
}

/** Notificação de compra com nomes reais de quem comprou nos últimos dias. */
export function BuyerToasts({ buyers }: { buyers: { name: string; at: string }[] }) {
  const [i, setI] = useState(-1);
  useEffect(() => {
    if (!buyers.length) return;
    let n = 0;
    const show = () => {
      setI(n % buyers.length);
      n += 1;
      setTimeout(() => setI(-1), 5000);
    };
    const first = setTimeout(show, 4000);
    const loop = setInterval(show, 14000);
    return () => {
      clearTimeout(first);
      clearInterval(loop);
    };
  }, [buyers]);
  if (i < 0 || !buyers[i]) return null;
  const mins = Math.max(1, Math.round((Date.now() - new Date(buyers[i].at).getTime()) / 60000));
  const when = mins < 60 ? `há ${mins} min` : mins < 1440 ? `há ${Math.round(mins / 60)} h` : `há ${Math.round(mins / 1440)} dia(s)`;
  return (
    <div className="bk-toast" role="status">
      <span className="ck-dot" aria-hidden="true" />
      <div><strong>{buyers[i].name}</strong> comprou {when}</div>
    </div>
  );
}

export function ChatBubble({ whatsapp }: { whatsapp: string }) {
  return (
    <a className="bk-chat" href={`https://wa.me/${whatsapp}`} target="_blank" rel="noopener noreferrer" aria-label="Falar com o suporte no WhatsApp">
      <svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.7 14.9L2 22l5.3-1.3A10 10 0 1 0 12 2zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.1-4.6-4-4.7-4.2-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.3 0 .5l-.3.5-.4.4c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1c.2-.3.4-.2.7-.1l2 1c.3.1.5.2.5.3.1.2.1.7-.1 1.3z" /></svg>
    </a>
  );
}
