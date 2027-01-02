'use client';

import Link from 'next/link';
import { useRef, useState, useTransition, type CSSProperties, type ReactNode } from 'react';
import { StoreBrand } from '@/components/checkout/store-brand';
import { CopyButton } from '@/components/client-ui';
import { ImagePicker } from '@/components/produto/image-picker';
import { exampleCode } from '@/lib/checkout-api-example';
import { Seg } from '@/components/seg';
import type { Ask, AskGroup } from '@/lib/handoff';

const GROUPS: { id: AskGroup; name: string; what: string; sees: string[] }[] = [
  { id: 'customer', name: 'Dados do comprador', what: 'Nome, e-mail e celular', sees: ['Nome', 'E-mail', 'Celular'] },
  { id: 'document', name: 'CPF ou CNPJ', what: 'O documento de quem compra', sees: ['CPF ou CNPJ'] },
  { id: 'address', name: 'Endereço de entrega', what: 'CEP, rua, número e cidade', sees: ['CEP e endereço'] },
];
const isLight = (hex: string) => [1, 3, 5].reduce((s, i, k) => s + parseInt(hex.slice(i, i + 2), 16) * [0.3, 0.59, 0.11][k], 0) > 140;
type Mode = 'checkout' | 'pix';
type Values = { id: string; name: string; color: string | null; logo: string | null; mode: Mode; ask: Ask; returnUrl: string; postbackUrl: string };

function Pick<T extends string>({ name, value, options, onPick }: { name: string; value: T; options: [T, string][]; onPick: (v: T) => void }) {
  return (
    <Seg className="ca-pick">
      {options.map(([v, label]) => (
        <label key={v} className={value === v ? 'on' : ''}>
          <input type="radio" name={name} value={v} checked={value === v} onChange={() => onPick(v)} />
          {label}
        </label>
      ))}
    </Seg>
  );
}

/** Desenho de um QR Code, só para a prévia: não é um código de verdade. */
function FakeQr() {
  const n = 21;
  const corner = (x: number, y: number) => (x < 8 && y < 8) || (x > n - 9 && y < 8) || (x < 8 && y > n - 9);
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!corner(x, y) && (x * 7 + y * 13 + x * y * 3) % 5 < 2) d += `M${x} ${y}h1v1h-1z`;
  return (
    <svg viewBox="0 0 21 21" shapeRendering="crispEdges" fill="currentColor" aria-hidden="true">
      <path d={d} />
      {[[0, 0], [14, 0], [0, 14]].map(([x, y]) => <path key={`${x}${y}`} fillRule="evenodd" d={`M${x} ${y}h7v7h-7zM${x + 1} ${y + 1}h5v5h-5zM${x + 2} ${y + 2}h3v3h-3z`} />)}
    </svg>
  );
}

/** Tudo de uma loja em uma tela: marca, como o comprador paga, quem pede cada dado, chave e código. O exemplo acompanha as escolhas. */
export function StoreForm({ store, accountColor, accountLogo, base, save, sample, keys }: {
  store: Values;
  accountColor: string;
  accountLogo: string | null;
  base: string;
  save: (fd: FormData) => Promise<{ error: string | null }>;
  sample: () => Promise<{ url: string } | { error: string }>;
  keys: ReactNode;
}) {
  const [v, setV] = useState(store);
  const [lang, setLang] = useState<'js' | 'php'>('js');
  const [dirty, setDirty] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [sampleError, setSampleError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [opening, startOpen] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  const set = (p: Partial<Values>) => { setV({ ...v, ...p }); setDirty(true); setNote(null); };
  // O seletor de imagem guarda a foto em campos ocultos: qualquer mudança neles também conta.
  const touched = () => { setDirty(true); setNote(null); };
  const code = exampleCode(lang, base, v.ask, v.mode);
  const accent = v.color ?? accountColor;
  const logo = store.logo ?? (v.name === store.name ? accountLogo : null);
  const fields = GROUPS.filter((g) => v.ask[g.id]).flatMap((g) => g.sees);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const fd = new FormData(form.current!);
    if (!v.color) fd.delete('color');
    start(async () => {
      const r = await save(fd);
      if (!r.error) setDirty(false);
      setNote(r.error ? { ok: false, text: r.error } : { ok: true, text: 'Salvo. Vale para os próximos pedidos.' });
    });
  }

  function openSample() {
    const tab = window.open('', '_blank');
    startOpen(async () => {
      const r = await sample();
      if ('url' in r) { if (tab) tab.location.href = r.url; else window.location.href = r.url; } else tab?.close();
      setSampleError('error' in r ? r.error : null);
    });
  }

  return (
    <div className="ca">
      <form ref={form} onSubmit={submit}>
        <h2><i>1</i>Marca da loja</h2>
        <p className="muted">É o que o comprador vê no checkout e na página do Pix.</p>
        <label className="ca-url">
          Nome
          <input name="name" value={v.name} minLength={2} maxLength={60} required onChange={(e) => set({ name: e.target.value })} />
        </label>
        <div className="st-brand">
          <div onClick={(e) => (e.target as HTMLElement).closest('.btn-danger') && touched()} onChange={touched} onDrop={touched}>
            <span className="st-lab">Logo (opcional)</span>
            <ImagePicker key={store.logo ?? 'sem'} current={store.logo} allowRemove alt="Logo da loja" hint="PNG sem fundo fica melhor" ratio="5 / 2" keepAlpha />
          </div>
          <div>
            <label>Cor<input name="color" type="color" value={accent} onChange={(e) => set({ color: e.target.value })} /></label>
            {v.color ? <button type="button" className="btn-sm" onClick={() => set({ color: null })}>Usar a cor da conta</button> : <small className="muted">É a cor da sua conta</small>}
          </div>
        </div>

        <h2 className="ca-next"><i>2</i>Como o comprador paga</h2>
        <Pick name="mode" value={v.mode} options={[['checkout', 'No checkout da Athenys'], ['pix', 'Dentro do meu site']]} onPick={(mode) => set({ mode })} />
        <p key={v.mode} className={`muted st-gap ${v.mode === 'checkout' ? 'sw-prev' : 'sw-next'}`}>{v.mode === 'checkout' ? 'O site envia o pedido e o comprador abre o checkout com a marca da loja.' : 'O site recebe o QR Code e mostra na própria página. O comprador não sai da loja.'}</p>

        <div className={`fold${v.mode === 'checkout' ? '' : ' off'}`} inert={v.mode !== 'checkout'}>
          <div>
            <h2 className="ca-next"><i>3</i>Quem pede cada dado</h2>
            <p className="muted">Marque o que a loja já pergunta antes de pagar. O checkout não pergunta de novo.</p>
            {GROUPS.map((g) => (
              <fieldset key={g.id}>
                <legend>{g.name}<small>{g.what}</small></legend>
                <Pick name={g.id} value={v.ask[g.id] ? 'athenys' : 'store'} options={[['athenys', 'A Athenys pede'], ['store', 'A loja já pede']]} onPick={(x) => set({ ask: { ...v.ask, [g.id]: x === 'athenys' } })} />
              </fieldset>
            ))}
          </div>
        </div>

        <h2 className="ca-next"><i>{v.mode === 'checkout' ? 4 : 3}</i>Depois do pagamento</h2>
        {v.mode === 'checkout' ? (
          <label className="ca-url">
            Endereço para voltar à loja (opcional)
            <input name="returnUrl" type="url" value={v.returnUrl} maxLength={1000} placeholder="https://sualoja.com.br/obrigado" onChange={(e) => set({ returnUrl: e.target.value })} />
          </label>
        ) : <input type="hidden" name="returnUrl" value={v.returnUrl} />}
        <label className="ca-url">
          Endereço que recebe o aviso de pago (opcional)
          <input name="postbackUrl" type="url" value={v.postbackUrl} maxLength={1000} placeholder="https://sualoja.com.br/avisos/athenys" onChange={(e) => set({ postbackUrl: e.target.value })} />
          <small className="muted">A Athenys avisa o site na hora em que o Pix cai. Ao receber, o site consulta a cobrança antes de liberar o pedido.</small>
        </label>

        <div className="ca-save st-save">
          <button type="submit" className="btn btn-primary" disabled={pending || !dirty}>{pending ? 'Salvando…' : 'Salvar loja'}</button>
          {note ? <span role="status" className={note.ok ? 'ca-ok' : 'ca-err'}>{note.text}</span> : dirty ? <span className="muted">Há mudanças sem salvar.</span> : null}
        </div>
      </form>

      <section>
        <div className="st-view" data-mode={v.mode} style={{ '--c': accent, '--on': isLight(accent) ? '#0a0a0b' : '#fff' } as CSSProperties}>
          <div className="st-slide" role="img" aria-label="Como fica o checkout da Athenys" aria-hidden={v.mode !== 'checkout'}>
            <div className="st-side"><StoreBrand name={v.name || 'Loja'} logo={logo} accent={accent} /><small>Resumo do seu pedido</small><b>Poltrona Olimpo</b><span>R$ 1.979,90</span></div>
            <div className="st-main">
              <b key={fields.length ? 'ask' : 'ready'} className="sw-up">{fields.length ? 'O comprador preenche' : 'Tudo pronto. Falta o Pix.'}</b>
              <div className={`fold${fields.length ? ' off' : ''}`}><p>Nome, endereço, CPF e celular já aparecem, com parte dos números escondida.</p></div>
              <ul>{GROUPS.flatMap((g) => g.sees.map((f) => <li key={f} className={`fold${v.ask[g.id] ? '' : ' off'}`}><span>{f}</span></li>))}</ul>
              <em>Gerar Pix</em>
            </div>
          </div>
          <div className="st-slide st-site" role="img" aria-label="Como fica o Pix dentro do seu site" aria-hidden={v.mode !== 'pix'}>
            <header><i /><i /><i /><span>{v.name || 'Seu site'}</span></header>
            <div className="st-qr"><FakeQr /></div>
            <div className="st-main"><b>Pague com Pix</b><p>O QR Code aparece na página do seu site, e o pedido continua nela.</p><em>Copiar código Pix</em></div>
          </div>
        </div>
        <div className={`fold${v.mode === 'checkout' ? '' : ' off'}`} inert={v.mode !== 'checkout'}>
          <div>
            <div className="ca-save st-open">
              <button type="button" className="btn" disabled={dirty || opening} onClick={openSample}>{opening ? 'Abrindo…' : 'Abrir um pedido de exemplo'}</button>
              <span className="muted">{dirty ? 'Salve para abrir com as mudanças.' : 'Abre o checkout de verdade, sem gerar Pix.'}</span>
            </div>
            {sampleError ? <p className="ca-err" role="alert">{sampleError}</p> : null}
          </div>
        </div>

        <h2 className="ca-next"><i>{v.mode === 'checkout' ? 5 : 4}</i>Chave desta loja</h2>
        {keys}

        <h2 className="ca-next"><i>{v.mode === 'checkout' ? 6 : 5}</i>Código para o site</h2>
        <p className="muted">É colocado uma vez só e serve para todos os clientes. A cada compra, ele envia sozinho os dados de quem está comprando naquela hora.</p>
        <div className="code-block">
          <div className="code-head">
            <Seg className="ca-tabs" role="group" aria-label="Linguagem do exemplo">
              {(['js', 'php'] as const).map((l) => <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)}>{l === 'js' ? 'Node.js' : 'PHP'}</button>)}
            </Seg>
            <CopyButton text={code} label="Copiar" />
          </div>
          <pre key={lang + v.mode}><code className={lang === 'js' ? 'sw-prev' : 'sw-next'}>{code}</code></pre>
        </div>
        <p className="muted">Quem cuida do site só confere se os nomes depois de <code>pedido</code> são os que ele usa. Todos os campos estão na <Link target="_blank" href={`/docs#${v.mode === 'checkout' ? 'create-checkout' : 'create-payment'}`}>documentação</Link>.</p>
      </section>
    </div>
  );
}
