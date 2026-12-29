'use client';

import { useMemo, useState, useTransition, type CSSProperties, type DragEvent } from 'react';
import Link from 'next/link';
import { Seg } from '@/components/seg';
import {
  BLOCK_LABELS,
  BUMP_LABELS,
  DARK_THEME,
  LIGHT_THEME,
  SEAL_LABELS,
  newBlock,
  newBlockId,
  themeVars,
  type Block,
  type BlockType,
  type Layout,
  type Row,
  type Theme,
} from '@/lib/checkout-layout';
import { BlockView } from './blocks';
import { CheckoutForm, type CheckoutProps } from './checkout-form';
import { ImageField, type UploadImage } from './image-field';

type Sel = { rowId: string; col: number; blockId: string } | null;
type Tab = 'componentes' | 'linhas' | 'config';

const ICONS: Record<BlockType, string> = {
  text: 'Aa',
  image: '▣',
  advantages: '✓✓',
  seal: '✪',
  header: '▤',
  list: '☰',
  timer: '⏱',
  testimonial: '❝',
  video: '▶',
};

/** Construtor de checkout: arrastar componentes, linhas de 1 a 3 colunas e tema. */
export function CheckoutBuilder({
  linkId,
  name,
  backHref,
  initial,
  preview,
  hasWhatsapp,
  save,
  upload,
}: {
  linkId: string;
  name: string;
  backHref: string;
  initial: Layout;
  preview: Omit<CheckoutProps, 'pay' | 'previewCoupon'>;
  hasWhatsapp: boolean;
  save: (json: string) => Promise<{ ok: boolean; error?: string }>;
  upload: UploadImage;
}) {
  const [layout, setLayout] = useState<Layout>(initial);
  const [saved, setSaved] = useState(JSON.stringify(initial));
  const [tab, setTab] = useState<Tab>('componentes');
  const [sel, setSel] = useState<Sel>(null);
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, start] = useTransition();
  const [dragOver, setDragOver] = useState<string | null>(null);
  const dirty = JSON.stringify(layout) !== saved;

  const selected = useMemo(() => {
    if (!sel) return null;
    const row = layout.rows.find((r) => r.id === sel.rowId);
    if (!row || row.kind !== 'row') return null;
    return row.cells[sel.col]?.find((b) => b.id === sel.blockId) ?? null;
  }, [layout, sel]);

  /* ----------------------------- edição ----------------------------- */

  function update(fn: (rows: Row[]) => Row[]) {
    setLayout((l) => ({ ...l, rows: fn(l.rows.map((r) => (r.kind === 'row' ? { ...r, cells: r.cells.map((c) => [...c]) } : r))) }));
  }

  function addRow(cols: 1 | 2 | 3, at?: number): string {
    const id = newBlockId();
    update((rows) => {
      const idx = at ?? rows.findIndex((r) => r.kind === 'checkout');
      const copy = [...rows];
      copy.splice(Math.max(0, idx), 0, { id, kind: 'row', cols, cells: Array.from({ length: cols }, () => []) });
      return copy;
    });
    return id;
  }

  function addBlock(type: BlockType, target?: { rowId: string; col: number }) {
    const block = newBlock(type);
    if (target) {
      update((rows) => rows.map((r) => (r.id === target.rowId && r.kind === 'row' ? { ...r, cells: r.cells.map((c, i) => (i === target.col ? [...c, block] : c)) } : r)));
      setSel({ rowId: target.rowId, col: target.col, blockId: block.id });
      return;
    }
    // Sem destino: cria uma linha de 1 coluna acima do formulário.
    const id = newBlockId();
    update((rows) => {
      const idx = rows.findIndex((r) => r.kind === 'checkout');
      const copy = [...rows];
      copy.splice(Math.max(0, idx), 0, { id, kind: 'row', cols: 1, cells: [[block]] });
      return copy;
    });
    setSel({ rowId: id, col: 0, blockId: block.id });
  }

  function patchBlock(p: Partial<Block>) {
    if (!sel) return;
    update((rows) =>
      rows.map((r) =>
        r.id === sel.rowId && r.kind === 'row'
          ? { ...r, cells: r.cells.map((c, i) => (i === sel.col ? c.map((b) => (b.id === sel.blockId ? ({ ...b, ...p } as Block) : b)) : c)) }
          : r,
      ),
    );
  }

  function removeBlock() {
    if (!sel) return;
    update((rows) => rows.map((r) => (r.id === sel.rowId && r.kind === 'row' ? { ...r, cells: r.cells.map((c, i) => (i === sel.col ? c.filter((b) => b.id !== sel.blockId) : c)) } : r)));
    setSel(null);
  }

  function moveRow(id: string, dir: -1 | 1) {
    update((rows) => {
      const i = rows.findIndex((r) => r.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= rows.length) return rows;
      const copy = [...rows];
      [copy[i], copy[j]] = [copy[j], copy[i]];
      return copy;
    });
  }

  function removeRow(id: string) {
    update((rows) => rows.filter((r) => r.id !== id || r.kind === 'checkout'));
    if (sel?.rowId === id) setSel(null);
  }

  function moveBlockTo(from: { rowId: string; col: number; blockId: string }, to: { rowId: string; col: number }) {
    let moving: Block | undefined;
    update((rows) => {
      const removed = rows.map((r) => {
        if (r.id !== from.rowId || r.kind !== 'row') return r;
        return { ...r, cells: r.cells.map((c, i) => (i === from.col ? c.filter((b) => (b.id === from.blockId ? ((moving = b), false) : true)) : c)) };
      });
      if (!moving) return rows;
      return removed.map((r) => (r.id === to.rowId && r.kind === 'row' ? { ...r, cells: r.cells.map((c, i) => (i === to.col ? [...c, moving!] : c)) } : r));
    });
    setSel({ rowId: to.rowId, col: to.col, blockId: from.blockId });
  }

  function setTheme(p: Partial<Theme>) {
    setLayout((l) => ({ ...l, theme: { ...l.theme, ...p } }));
  }

  /* ----------------------------- arrastar ----------------------------- */

  function onDropCell(e: DragEvent, rowId: string, col: number) {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(null);
    const data = e.dataTransfer.getData('text/plain');
    if (data.startsWith('new:')) addBlock(data.slice(4) as BlockType, { rowId, col });
    else if (data.startsWith('move:')) {
      const [, r, c, b] = data.split(':');
      moveBlockTo({ rowId: r, col: Number(c), blockId: b }, { rowId, col });
    }
  }

  function onDropCanvas(e: DragEvent, index: number) {
    e.preventDefault();
    setDragOver(null);
    const data = e.dataTransfer.getData('text/plain');
    if (data.startsWith('row:')) addRow(Number(data.slice(4)) as 1 | 2 | 3, index);
    else if (data.startsWith('new:')) {
      const rowId = addRow(1, index);
      const block = newBlock(data.slice(4) as BlockType);
      update((rows) => rows.map((r) => (r.id === rowId && r.kind === 'row' ? { ...r, cells: [[block]] } : r)));
      setSel({ rowId, col: 0, blockId: block.id });
    }
  }

  function doSave(open?: boolean) {
    setMsg(null);
    const json = JSON.stringify(layout);
    start(async () => {
      const r = await save(json);
      if (r.ok) {
        setSaved(json);
        setMsg({ ok: true, text: 'Checkout salvo.' });
        if (open) window.open(`/l/${linkId}`, '_blank', 'noopener');
      } else setMsg({ ok: false, text: r.error ?? 'Não foi possível salvar.' });
    });
  }

  const noop = async () => ({ error: 'Prévia' });
  const noCoupon = async () => ({ ok: false as const, error: 'Prévia' });

  return (
    <div className="bd">
      <header className="bd-top">
        <Link href={backHref} className="bd-back" aria-label="Voltar">←</Link>
        <span className="bd-name">{name}</span>
        <Seg className="bd-devices" role="group" aria-label="Prévia">
          <button type="button" className={device === 'desktop' ? 'on' : ''} onClick={() => setDevice('desktop')} aria-pressed={device === 'desktop'} title="Computador" aria-label="Computador"><svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2" y="4" width="16" height="12" rx="2" /></svg></button>
          <button type="button" className={device === 'mobile' ? 'on' : ''} onClick={() => setDevice('mobile')} aria-pressed={device === 'mobile'} title="Celular" aria-label="Celular"><svg viewBox="0 0 20 20" aria-hidden="true"><rect x="5.5" y="2" width="9" height="16" rx="2" /></svg></button>
        </Seg>
        <div className="bd-actions">
          {msg ? <span className={`small ${msg.ok ? 'ck-ok' : 'ck-err'}`} style={{ margin: 0 }}>{msg.text}</span> : null}
          <button type="button" className="btn-primary" onClick={() => doSave()} disabled={saving}>
            {saving ? 'Salvando…' : 'Salvar'}{dirty ? <i className="bd-dot" aria-label="alterações não salvas" /> : null}
          </button>
          <button type="button" className="btn" onClick={() => doSave(true)} disabled={saving}>Preview</button>
        </div>
      </header>

      <div className="bd-body">
        <div className="bd-stage" onClick={() => setSel(null)}>
          <div
            className={`bd-canvas ck${layout.theme.mode === 'light' ? ' ck-light' : ''}${device === 'mobile' ? ' ck-m' : ''}`}
            style={themeVars(layout.theme) as CSSProperties}
          >
            {layout.rows.map((r, idx) => (
              <div key={r.id}>
                <div
                  className={`bd-gap${dragOver === `gap${idx}` ? ' over' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(`gap${idx}`);
                  }}
                  onDragLeave={() => setDragOver(null)}
                  onDrop={(e) => onDropCanvas(e, idx)}
                />
                <div className={`bd-row${r.kind === 'checkout' ? ' is-ck' : ''}`}>
                  <div className="bd-row-tools" onClick={(e) => e.stopPropagation()}>
                    <span>{r.kind === 'checkout' ? 'Formulário de pagamento' : `Linha · ${r.cols} ${r.cols === 1 ? 'coluna' : 'colunas'}`}</span>
                    <button type="button" onClick={() => moveRow(r.id, -1)} title="Subir">↑</button>
                    <button type="button" onClick={() => moveRow(r.id, 1)} title="Descer">↓</button>
                    {r.kind === 'row' ? <button type="button" onClick={() => removeRow(r.id)} title="Remover linha">✕</button> : null}
                  </div>
                  {r.kind === 'checkout' ? (
                    <div className="bd-inert" aria-hidden="true">
                      <CheckoutForm {...preview} bumpStyle={layout.theme.bump} pay={noop} previewCoupon={noCoupon} />
                    </div>
                  ) : (
                    <div className={`bk-row c${r.cols}`}>
                      {r.cells.map((cell, ci) => (
                        <div
                          key={ci}
                          className={`bk-cell bd-cell${dragOver === `${r.id}:${ci}` ? ' over' : ''}`}
                          onDragOver={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setDragOver(`${r.id}:${ci}`);
                          }}
                          onDragLeave={() => setDragOver(null)}
                          onDrop={(e) => onDropCell(e, r.id, ci)}
                          onClick={(e) => e.stopPropagation()}
                        >
                          {cell.length === 0 ? <div className="bd-empty">Arraste um componente aqui</div> : null}
                          {cell.map((b) => (
                            <div
                              key={b.id}
                              className={`bd-block${sel?.blockId === b.id ? ' on' : ''}`}
                              draggable
                              onDragStart={(e) => e.dataTransfer.setData('text/plain', `move:${r.id}:${ci}:${b.id}`)}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSel({ rowId: r.id, col: ci, blockId: b.id });
                              }}
                            >
                              <BlockView b={b} />
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
            <div
              className={`bd-gap last${dragOver === 'gapEnd' ? ' over' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver('gapEnd');
              }}
              onDragLeave={() => setDragOver(null)}
              onDrop={(e) => onDropCanvas(e, layout.rows.length)}
            />
          </div>
        </div>

        <aside className="bd-panel">
          {selected ? (
            <BlockEditor key={selected.id} block={selected} upload={upload} onChange={patchBlock} onRemove={removeBlock} onClose={() => setSel(null)} />
          ) : (
            <>
              <Seg className="bd-tabs" role="tablist">
                {(['componentes', 'linhas', 'config'] as const).map((t) => (
                  <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
                    {t === 'componentes' ? 'Componentes' : t === 'linhas' ? 'Linhas' : 'Configurações'}
                  </button>
                ))}
              </Seg>
              {tab === 'componentes' ? (
                <>
                  <p className="bd-hint">Arraste para o checkout ou clique para adicionar acima do formulário.</p>
                  <div className="bd-palette">
                    {(Object.keys(BLOCK_LABELS) as BlockType[]).map((t) => (
                      <button key={t} type="button" draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', `new:${t}`)} onClick={() => addBlock(t)}>
                        <span aria-hidden="true">{ICONS[t]}</span>
                        {BLOCK_LABELS[t]}
                      </button>
                    ))}
                  </div>
                  <div className="bd-sub">Componentes extras</div>
                  <label className="toggle-row"><span><strong>Notificação de compra</strong><small>Mostra o primeiro nome de quem comprou de verdade nos últimos 7 dias.</small></span><input type="checkbox" checked={layout.theme.notifications} onChange={(e) => setTheme({ notifications: e.target.checked })} /></label>
                  <label className="toggle-row"><span><strong>Chat no WhatsApp</strong><small>{hasWhatsapp ? 'Botão flutuante para o WhatsApp de suporte.' : 'Informe o WhatsApp de suporte em Entrega para usar.'}</small></span><input type="checkbox" checked={layout.theme.chat} disabled={!hasWhatsapp} onChange={(e) => setTheme({ chat: e.target.checked })} /></label>
                </>
              ) : null}
              {tab === 'linhas' ? (
                <>
                  <p className="bd-hint">Arraste uma linha para o checkout ou clique para adicionar acima do formulário. Depois solte componentes nas colunas.</p>
                  <div className="bd-rows">
                    {([1, 2, 3] as const).map((n) => (
                      <button key={n} type="button" draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', `row:${n}`)} onClick={() => addRow(n)} aria-label={`Linha com ${n} colunas`}>
                        {Array.from({ length: n }, (_, i) => <span key={i}>{i + 1}</span>)}
                      </button>
                    ))}
                  </div>
                </>
              ) : null}
              {tab === 'config' ? <ThemeEditor theme={layout.theme} onChange={setTheme} /> : null}
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

/* ----------------------------- painéis ----------------------------- */

function ColorField({ label, value, onChange, allowEmpty }: { label: string; value: string; onChange: (v: string) => void; allowEmpty?: boolean }) {
  return (
    <label className="bd-color">
      <span>{label}</span>
      <span className="row" style={{ gap: 6 }}>
        {allowEmpty && value ? <button type="button" className="btn-sm" onClick={() => onChange('')}>Padrão</button> : null}
        <input type="color" value={value || '#000000'} onChange={(e) => onChange(e.target.value)} />
      </span>
    </label>
  );
}

function ThemeEditor({ theme, onChange }: { theme: Theme; onChange: (p: Partial<Theme>) => void }) {
  return (
    <div className="bd-form">
      <label>Tema
        <select
          value={theme.mode}
          onChange={(e) => {
            const base = e.target.value === 'light' ? LIGHT_THEME : DARK_THEME;
            onChange({ ...base, bump: theme.bump, notifications: theme.notifications, chat: theme.chat });
          }}
        >
          <option value="dark">Escuro (Athenys)</option>
          <option value="light">Claro</option>
        </select>
      </label>
      <ColorField label="Cor de destaque (botões e preço)" value={theme.accent} onChange={(v) => onChange({ accent: v })} />
      <ColorField label="Cor primária do texto" value={theme.text} onChange={(v) => onChange({ text: v })} />
      <ColorField label="Cor secundária do texto" value={theme.muted} onChange={(v) => onChange({ muted: v })} />
      <ColorField label="Cor de fundo" value={theme.bg} onChange={(v) => onChange({ bg: v })} />
      <ColorField label="Fundo do formulário" value={theme.panel} onChange={(v) => onChange({ panel: v })} />
      <ColorField label="Cor das bordas" value={theme.border} onChange={(v) => onChange({ border: v })} />
      <div className="bd-sub">Modelo do order bump</div>
      {(Object.keys(BUMP_LABELS) as (keyof typeof BUMP_LABELS)[]).map((k) => (
        <label key={k} className={`choice${theme.bump === k ? ' on' : ''}`} style={{ marginBottom: 8 }}>
          <input type="radio" name="bump" checked={theme.bump === k} onChange={() => onChange({ bump: k })} />
          <strong>{BUMP_LABELS[k].title}{k === 'destaque' ? ' · Padrão' : ''}</strong>
          <small>{BUMP_LABELS[k].text}</small>
        </label>
      ))}
    </div>
  );
}

function ItemsField({ items, onChange }: { items: string[]; onChange: (v: string[]) => void }) {
  return (
    <label>Itens (um por linha)
      <textarea rows={5} value={items.join('\n')} onChange={(e) => onChange(e.target.value.split('\n').slice(0, 12))} />
    </label>
  );
}

function BlockEditor({ block: b, upload, onChange, onRemove, onClose }: { block: Block; upload: UploadImage; onChange: (p: Partial<Block>) => void; onRemove: () => void; onClose: () => void }) {
  return (
    <div className="bd-form">
      <div className="spread" style={{ marginBottom: 12 }}>
        <button type="button" className="btn-sm" onClick={onClose}>← Componentes</button>
        <strong>{BLOCK_LABELS[b.type]}</strong>
      </div>
      {b.type === 'text' ? (
        <>
          <label>Texto<textarea rows={4} maxLength={600} value={b.text} onChange={(e) => onChange({ text: e.target.value })} /></label>
          <div className="form-row">
            <label>Tamanho<select value={b.size} onChange={(e) => onChange({ size: e.target.value as 'md' })}><option value="sm">Pequeno</option><option value="md">Médio</option><option value="lg">Grande</option><option value="xl">Enorme</option></select></label>
            <label>Alinhamento<select value={b.align} onChange={(e) => onChange({ align: e.target.value as 'center' })}><option value="left">Esquerda</option><option value="center">Centro</option><option value="right">Direita</option></select></label>
          </div>
          <label className="check"><input type="checkbox" checked={b.bold} onChange={(e) => onChange({ bold: e.target.checked })} /> Negrito</label>
          <ColorField label="Cor do texto" value={b.color} allowEmpty onChange={(v) => onChange({ color: v })} />
          <ColorField label="Cor de fundo" value={b.bg} allowEmpty onChange={(v) => onChange({ bg: v })} />
        </>
      ) : null}
      {b.type === 'image' ? (
        <>
          <ImageField label="Imagem" hint="JPG, PNG ou WebP." wide value={b.url} onChange={(url) => onChange({ url })} upload={upload} />
          <label>Ao clicar, abrir (opcional)<input type="url" value={b.link} onChange={(e) => onChange({ link: e.target.value })} placeholder="https://" /></label>
          <label className="check"><input type="checkbox" checked={b.rounded} onChange={(e) => onChange({ rounded: e.target.checked })} /> Cantos arredondados</label>
        </>
      ) : null}
      {b.type === 'advantages' ? (
        <>
          <label>Título<input maxLength={80} value={b.title} onChange={(e) => onChange({ title: e.target.value })} /></label>
          <ItemsField items={b.items} onChange={(items) => onChange({ items })} />
        </>
      ) : null}
      {b.type === 'seal' ? (
        <>
          <label>Ícone<select value={b.kind} onChange={(e) => onChange({ kind: e.target.value as 'secure' })}>{Object.entries(SEAL_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Título<input maxLength={60} value={b.title} onChange={(e) => onChange({ title: e.target.value })} /></label>
          <label>Texto<input maxLength={160} value={b.text} onChange={(e) => onChange({ text: e.target.value })} /></label>
        </>
      ) : null}
      {b.type === 'header' ? (
        <>
          <ImageField label="Imagem de fundo (opcional)" hint="JPG, PNG ou WebP. Deitada fica melhor." wide value={b.url} onChange={(url) => onChange({ url })} upload={upload} />
          <label>Título<input maxLength={100} value={b.title} onChange={(e) => onChange({ title: e.target.value })} /></label>
          <label>Subtítulo<input maxLength={200} value={b.subtitle} onChange={(e) => onChange({ subtitle: e.target.value })} /></label>
        </>
      ) : null}
      {b.type === 'list' ? (
        <>
          <label>Título<input maxLength={80} value={b.title} onChange={(e) => onChange({ title: e.target.value })} /></label>
          <label>Estilo<select value={b.style} onChange={(e) => onChange({ style: e.target.value as 'check' })}><option value="check">Check</option><option value="number">Numerada</option><option value="dot">Pontos</option></select></label>
          <ItemsField items={b.items} onChange={(items) => onChange({ items })} />
        </>
      ) : null}
      {b.type === 'timer' ? (
        <>
          <label>Minutos (1 a 120)<input type="number" min={1} max={120} value={b.minutes} onChange={(e) => onChange({ minutes: Math.max(1, Math.min(120, Number(e.target.value) || 1)) })} /></label>
          <label>Texto<input maxLength={80} value={b.text} onChange={(e) => onChange({ text: e.target.value })} /></label>
          <ColorField label="Cor de fundo" value={b.bg} allowEmpty onChange={(v) => onChange({ bg: v })} />
          <ColorField label="Cor do texto" value={b.color} allowEmpty onChange={(v) => onChange({ color: v })} />
          <p className="small muted">O prazo começa quando o comprador abre o checkout e fica salvo no navegador dele.</p>
        </>
      ) : null}
      {b.type === 'testimonial' ? (
        <>
          <label>Foto (https, opcional)<input type="url" value={b.photo} onChange={(e) => onChange({ photo: e.target.value })} /></label>
          <label>Nome<input maxLength={40} value={b.name} onChange={(e) => onChange({ name: e.target.value })} /></label>
          <label>Depoimento<textarea rows={4} maxLength={300} value={b.text} onChange={(e) => onChange({ text: e.target.value })} /></label>
          <label>Estrelas<select value={b.stars} onChange={(e) => onChange({ stars: Number(e.target.value) })}>{[5, 4, 3, 2, 1, 0].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
          <p className="small muted">Use depoimentos reais de clientes.</p>
        </>
      ) : null}
      {b.type === 'video' ? (
        <label>Link do vídeo<input type="url" value={b.url} onChange={(e) => onChange({ url: e.target.value })} placeholder="https://youtube.com/watch?v=..." /></label>
      ) : null}
      <button type="button" className="btn btn-danger" style={{ marginTop: 14 }} onClick={onRemove}>Remover componente</button>
    </div>
  );
}
