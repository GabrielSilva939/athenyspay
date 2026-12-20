'use client';

import { useMemo, useState } from 'react';
import { CopyButton } from '@/components/client-ui';

type Checkout = { id: string; name: string; url: string };

const FIELDS = [
  { key: 'utm_source', label: 'Origem (utm_source)', placeholder: 'FB, google, instagram' },
  { key: 'utm_campaign', label: 'Campanha (utm_campaign)', placeholder: 'black-friday' },
  { key: 'utm_medium', label: 'Conjunto (utm_medium)', placeholder: 'publico-quente' },
  { key: 'utm_content', label: 'Anúncio (utm_content)', placeholder: 'video-depoimento' },
  { key: 'utm_term', label: 'Posicionamento (utm_term)', placeholder: 'stories' },
] as const;

/** Monta o link do checkout com as UTMs, para colar na bio, no WhatsApp ou num anúncio. */
export function UtmBuilder({ checkouts }: { checkouts: Checkout[] }) {
  const [base, setBase] = useState(checkouts[0]?.url ?? '');
  const [vals, setVals] = useState<Record<string, string>>({});
  const url = useMemo(() => {
    if (!base) return '';
    const u = new URL(base);
    for (const f of FIELDS) {
      const v = (vals[f.key] ?? '').trim();
      if (v) u.searchParams.set(f.key, v);
    }
    return u.toString();
  }, [base, vals]);

  if (!checkouts.length) return <p className="small muted">Crie um produto para gerar links rastreados.</p>;

  return (
    <div className="trk-builder">
      <label>
        Checkout
        <select value={base} onChange={(e) => setBase(e.target.value)}>
          {checkouts.map((c) => (
            <option key={c.id} value={c.url}>{c.name}</option>
          ))}
        </select>
      </label>
      <div className="trk-builder-grid">
        {FIELDS.map((f) => (
          <label key={f.key}>
            {f.label}
            <input value={vals[f.key] ?? ''} placeholder={f.placeholder} onChange={(e) => setVals((v) => ({ ...v, [f.key]: e.target.value }))} />
          </label>
        ))}
      </div>
      <div className="trk-copy">
        <code>{url}</code>
        <CopyButton text={url} label="Copiar link" className="btn btn-primary btn-sm" />
      </div>
    </div>
  );
}
