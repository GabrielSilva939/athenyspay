'use client';

import { useState, type CSSProperties } from 'react';

/** Se o desenho do logo é claro ou escuro. Serve para pôr um fundo atrás quando ele sumiria na página. */
function inkOf(img: HTMLImageElement): 'light' | 'dark' | '' {
  try {
    const c = document.createElement('canvas');
    c.width = 120;
    c.height = Math.max(1, Math.round((120 * img.naturalHeight) / img.naturalWidth));
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(img, 0, 0, c.width, c.height);
    const px = g.getImageData(0, 0, c.width, c.height).data;
    // Logo com fundo próprio já se destaca sozinho.
    if (px[3] > 250) return '';
    let [sum, dark, n] = [0, 0, 0];
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] < 120) continue;
      const l = px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11;
      sum += l;
      if (l < 85) dark++;
      n++;
    }
    if (!n) return '';
    // Símbolo claro com o nome em preto: a média engana, mas o nome sumiria no fundo escuro.
    return sum / n < 85 || dark / n > 0.35 ? 'dark' : sum / n > 170 ? 'light' : '';
  } catch {
    return '';
  }
}

/**
 * Marca da loja no topo do checkout. Logo deitado já traz o nome escrito e aparece sozinho;
 * logo quadrado fica ao lado do nome. Sem logo, a inicial na cor da loja.
 */
export function StoreBrand({ name, logo, accent }: { name: string; logo: string | null; accent: string }) {
  const [shape, setShape] = useState<{ logo: string; kind: 'wide' | 'square' | 'broken'; ink: string } | null>(null);
  const kind = logo && shape?.logo === logo ? shape.kind : null;
  const measure = (img: HTMLImageElement | null) => {
    if (!logo || !img?.complete || kind) return;
    setShape({ logo, kind: !img.naturalWidth ? 'broken' : img.naturalWidth > img.naturalHeight * 1.7 ? 'wide' : 'square', ink: img.naturalWidth ? inkOf(img) : '' });
  };
  if (!logo || kind === 'broken') {
    return (
      <div className="ck-brand">
        <div className="ck-logo" style={{ background: accent } as CSSProperties}>{name.slice(0, 1).toUpperCase()}</div>
        <strong>{name}</strong>
      </div>
    );
  }
  return (
    <div className="ck-brand">
      <img className={`ck-logo-img ${kind ? `ink-${shape!.ink}` : ''}`} src={logo} alt={kind === 'square' ? '' : name} ref={measure} onLoad={(e) => measure(e.currentTarget)} onError={(e) => measure(e.currentTarget)} />
      {kind === 'square' ? <strong>{name}</strong> : null}
    </div>
  );
}
