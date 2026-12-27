'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CopyButton } from '@/components/client-ui';
import { PHYSICAL_LIMITS, combinations, variantQuery, type ProductOption, type Variant } from '@/lib/physical';

const SUGGESTED = ['Cor', 'Tamanho', 'Modelo', 'Voltagem'];

/** Opções do produto (Cor, Tamanho), a foto de cada valor e o estoque de cada combinação. */
export function OptionsEditor({ initial, variants, photos, photosHref, checkoutUrl, save }: {
  initial: ProductOption[];
  variants: Variant[];
  photos: string[];
  photosHref: string;
  checkoutUrl: string;
  save: (options: ProductOption[], stock: Record<string, string>) => Promise<{ ok: true } | { ok: false; error: string }>;
}) {
  const router = useRouter();
  const [options, setOptions] = useState(initial);
  const [draft, setDraft] = useState<string[]>(() => initial.map(() => ''));
  const [stock, setStock] = useState<Record<string, string>>({});
  const [picking, setPicking] = useState<string | null>(null);
  const [all, setAll] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();
  const saved = new Map(variants.map((v) => [v.label, v.stock === null ? '' : String(v.stock)]));
  const labels = combinations(options.filter((o) => o.values.length));
  const patch = (i: number, p: Partial<ProductOption>) => { setMsg(null); setOptions((l) => l.map((o, j) => (j === i ? { ...o, ...p } : o))); };

  function addValues(i: number) {
    const have = new Set(options[i].values.map((v) => v.label.toLowerCase()));
    const fresh = draft[i].split(',').map((s) => s.trim()).filter((s) => s && !have.has(s.toLowerCase()) && have.add(s.toLowerCase()));
    if (fresh.length) patch(i, { values: [...options[i].values, ...fresh.map((label) => ({ label, photo: null }))] });
    setDraft((d) => d.map((x, j) => (j === i ? '' : x)));
  }

  function doSave() {
    const pending = draft.findIndex((d) => d.trim());
    if (pending >= 0) return setMsg({ ok: false, text: `Clique em Adicionar para incluir "${draft[pending].trim()}" ou apague o texto.` });
    const changed = Object.fromEntries(Object.entries(stock).filter(([l, v]) => labels.includes(l) && v.trim() !== (saved.get(l) ?? '')));
    start(async () => {
      const r = await save(options, changed);
      setMsg(r.ok ? { ok: true, text: 'Variações salvas.' } : { ok: false, text: r.error });
      if (r.ok) {
        setStock({});
        router.refresh();
      }
    });
  }

  return (
    <div className="op">
      {options.map((o, i) => (
        <div className="card" key={i}>
          <div className="spread">
            <label className="op-name">Nome da opção<input list="op-names" maxLength={30} value={o.name} placeholder={SUGGESTED[i]} onChange={(e) => patch(i, { name: e.target.value })} /></label>
            <button type="button" className="ed-link" onClick={() => { setMsg(null); setOptions((l) => l.filter((_, j) => j !== i)); setDraft((d) => d.filter((_, j) => j !== i)); }}>Tirar opção</button>
          </div>
          <ul className="op-values">
            {o.values.map((v, k) => {
              const id = `${i}-${k}`;
              const setPhoto = (photo: string | null) => { patch(i, { values: o.values.map((x, j) => (j === k ? { ...x, photo } : x)) }); setPicking(null); };
              return (
                <li key={v.label}>
                  {photos.length ? (
                    <button type="button" className="op-pic" aria-expanded={picking === id} aria-label={`Foto de ${v.label}`} title="Escolher a foto" onClick={() => setPicking(picking === id ? null : id)}>{v.photo ? <img src={v.photo} alt="" /> : '+'}</button>
                  ) : null}
                  <span>{v.label}</span>
                  <button type="button" className="op-x" aria-label={`Tirar ${v.label}`} onClick={() => patch(i, { values: o.values.filter((_, j) => j !== k) })}>×</button>
                  {picking === id ? (
                    <div className="op-pick">
                      {photos.map((p) => <button key={p} type="button" className={p === v.photo ? 'on' : ''} onClick={() => setPhoto(p)}><img src={p} alt="" /></button>)}
                      {v.photo ? <button type="button" className="txt" onClick={() => setPhoto(null)}>Sem foto</button> : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <div className="op-add">
            <input
              aria-label={`Valores de ${o.name || 'opção'}`}
              placeholder={o.name.toLowerCase() === 'tamanho' ? 'P, M, G, GG' : 'Preto, Branco, Azul'}
              value={draft[i]}
              onChange={(e) => setDraft((d) => d.map((x, j) => (j === i ? e.target.value : x)))}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addValues(i); } }}
            />
            <button type="button" className="btn" disabled={!draft[i].trim()} onClick={() => addValues(i)}>Adicionar</button>
          </div>
        </div>
      ))}
      <datalist id="op-names">{SUGGESTED.map((s) => <option key={s} value={s} />)}</datalist>
      {options.length < PHYSICAL_LIMITS.options ? (
        <button type="button" className="btn" onClick={() => { setOptions((l) => [...l, { name: l.some((o) => o.name === 'Cor') ? 'Tamanho' : 'Cor', values: [] }]); setDraft((d) => [...d, '']); }}>+ Adicionar opção</button>
      ) : null}
      {!photos.length && options.length ? <p className="small muted">Para o comprador ver a foto de cada cor, <Link href={photosHref}>coloque as fotos do produto</Link>.</p> : null}

      {labels.length ? (
        <div className="card">
          <h3>Estoque de cada variação</h3>
          <p className="small muted">Vazio não controla estoque. Com 0, a variação aparece como esgotada. Cada venda paga dá baixa sozinha.</p>
          {labels.length > 1 ? (
            <div className="op-add">
              <input inputMode="numeric" aria-label="Estoque para todas" placeholder="Mesmo estoque para todas" value={all} onChange={(e) => setAll(e.target.value.replace(/\D/g, ''))} />
              <button type="button" className="btn" disabled={!all} onClick={() => { setMsg(null); setStock(Object.fromEntries(labels.map((l) => [l, all]))); setAll(''); }}>Aplicar</button>
            </div>
          ) : null}
          <div className="op-stock">
            {labels.map((l) => (
              <label key={l}><span>{l}</span><input inputMode="numeric" placeholder="Sem controle" value={stock[l] ?? saved.get(l) ?? ''} onChange={(e) => { setMsg(null); setStock((s) => ({ ...s, [l]: e.target.value.replace(/\D/g, '') })); }} /></label>
            ))}
          </div>
        </div>
      ) : null}

      {variants.length ? (
        <div className="card">
          <h3>Link de compra de cada variação</h3>
          <p className="small muted">Coloque no botão de comprar da sua loja. O comprador já chega com a escolha no resumo do pedido. Para mais de uma unidade, acrescente <code>&amp;qtd=2</code> no fim.</p>
          <ul className="op-links">
            {variants.map((v) => {
              const url = checkoutUrl + variantQuery(initial, v.label);
              return <li key={v.label}><span>{v.label}</span><code>{url.replace(/^https?:\/\//, '')}</code><CopyButton text={url} label="Copiar link" className="btn btn-sm" /></li>;
            })}
          </ul>
        </div>
      ) : null}

      <div className="row op-save">
        <button type="button" className="btn-primary" disabled={busy} onClick={doSave}>{busy ? 'Salvando…' : 'Salvar variações'}</button>
        {msg ? <span className={`small ${msg.ok ? 'ck-ok' : 'ck-err'}`} style={{ margin: 0 }} role="status">{msg.text}</span> : null}
      </div>
    </div>
  );
}
