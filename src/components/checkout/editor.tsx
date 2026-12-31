'use client';

import { useEffect, useMemo, useRef, useState, useTransition, type CSSProperties, type ReactNode } from 'react';
import Link from 'next/link';
import { Seg } from '@/components/seg';
import { useRouter } from 'next/navigation';
import { checkoutTheme, safeUrl, takeLeadTimer, themeVars, type Layout } from '@/lib/checkout-layout';
import { CopyButton } from '@/components/client-ui';
import { RowsView } from './blocks';
import { CheckoutForm, type CheckoutProps, type CheckoutTestimonial } from './checkout-form';
import { ImageField, type UploadImage } from './image-field';
import { StoreBrand } from './store-brand';

type Values = {
  headline: string;
  message: string;
  successMessage: string;
  accentColor: string;
  imageUrl: string;
  bannerUrl: string;
  timerMinutes: number;
  timerText: string;
  guaranteeDays: number;
  testimonials: CheckoutTestimonial[];
  showSalesCount: boolean;
  requirePhone: boolean;
  requireDocument: boolean;
  notice: string;
  pixPercent: number;
  giftTitle: string;
  giftPhoto: string;
  giftFrom: string;
};
type Result = { ok: true } | { ok: false; error: string };
type Settings = { headline: string; message: string; accentColor: string; successMessage: string };
type Extras = {
  imageUrl: string; bannerUrl: string; timerMinutes: string; timerText: string; guaranteeDays: string; testimonials: CheckoutTestimonial[];
  showSalesCount: boolean; requirePhone: boolean; requireDocument: boolean;
};
type Perks = { notice: string; pixPercent: string; giftTitle: string; giftPhoto: string; giftFrom: string };
type PreviewBase = Omit<CheckoutProps, 'pay' | 'previewCoupon' | 'accent' | 'title' | 'message' | 'guaranteeDays' | 'testimonials' | 'salesCount' | 'requirePhone' | 'requireDocument'>;

const SWATCHES = ['#D9A84E', '#22C55E', '#3B82F6', '#8B5CF6', '#EF4444', '#F97316'];
const GUARANTEES = [0, 7, 15, 30];
const DESKTOP_WIDTH = 1100;
// O de produto físico tem três colunas no computador.
const WIDE_WIDTH = 1360;
const brl = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const noPay = async () => ({ error: 'Prévia' });
const noCoupon = async () => ({ ok: false as const, error: 'Prévia' });

/** Edição do checkout: opções em seções à esquerda e a página do comprador, ao vivo, à direita. */
export function CheckoutEditor({
  link, back, canEdit, brand, layout, salesCount, productGuarantee, initial, preview, save, addBump, removeBump, upload,
}: {
  link: { id: string; name: string; active: boolean; url: string };
  /** `store`: página do produto que liga o checkout ao site da loja. */
  back: { href: string; label: string; store?: string };
  canEdit: boolean;
  brand: { name: string; logo: string | null; color: string };
  /** Layout do construtor. Quando existe, as cores vêm dele. */
  layout: Layout | null;
  salesCount: number;
  productGuarantee: number;
  initial: Values;
  preview: PreviewBase;
  save: (settings: Settings, extras: Extras, perks: Perks | null) => Promise<Result>;
  addBump: (title: string, description: string, amount: string, photo: string) => Promise<Result>;
  removeBump: (id: string) => Promise<Result>;
  upload: UploadImage;
}) {
  const router = useRouter();
  const [v, setV] = useState<Values>(initial);
  const [saved, setSaved] = useState(() => JSON.stringify(initial));
  const [open, setOpen] = useState<string>('imagens');
  const [device, setDevice] = useState<'mobile' | 'desktop'>('mobile');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, start] = useTransition();
  const dirty = JSON.stringify(v) !== saved;
  const set = (p: Partial<Values>) => {
    setMsg(null);
    setV((old) => ({ ...old, ...p }));
  };

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function doSave() {
    const snapshot = JSON.stringify(v);
    start(async () => {
      const r = await save(
        { headline: v.headline, message: v.message, accentColor: v.accentColor, successMessage: v.successMessage },
        {
          imageUrl: v.imageUrl,
          bannerUrl: v.bannerUrl,
          timerMinutes: String(v.timerMinutes),
          timerText: v.timerText,
          guaranteeDays: String(v.guaranteeDays),
          testimonials: v.testimonials,
          showSalesCount: v.showSalesCount,
          requirePhone: v.requirePhone,
          requireDocument: v.requireDocument,
        },
        preview.physical ? { notice: v.notice, pixPercent: String(v.pixPercent), giftTitle: v.giftTitle, giftPhoto: v.giftPhoto, giftFrom: v.giftFrom } : null,
      );
      if (r.ok) {
        setSaved(snapshot);
        setMsg({ ok: true, text: 'Checkout salvo.' });
      } else setMsg({ ok: false, text: r.error });
    });
  }

  const validColor = /^#[0-9a-fA-F]{6}$/.test(v.accentColor);
  const accent = validColor ? v.accentColor : brand.color;
  const theme = checkoutTheme(layout, !!preview.physical, accent);
  const linkPhoto = safeUrl(v.imageUrl);
  const physical = preview.physical && linkPhoto ? { ...preview.physical, photos: [linkPhoto, ...preview.physical.photos.filter((p) => p !== linkPhoto)] } : preview.physical;
  const testimonials = v.testimonials.filter((t) => t.name.trim() && t.text.trim());
  const giftFrom = Math.round(Number(v.giftFrom.replace(/\./g, '').replace(',', '.')) * 100);
  const perks = { notice: v.notice.trim(), pixPercent: v.pixPercent, gift: v.giftTitle.trim() && giftFrom >= 100 ? { title: v.giftTitle.trim(), photo: safeUrl(v.giftPhoto) || null, fromCents: giftFrom } : null };
  const lead = preview.physical && layout && !v.timerMinutes ? takeLeadTimer(layout.rows.slice(0, layout.rows.findIndex((r) => r.kind === 'checkout'))) : null;
  const intro = (
    <>
      {safeUrl(v.bannerUrl) ? <img className="ck-banner" src={safeUrl(v.bannerUrl)} alt="" /> : null}
      {lead ? <RowsView rows={lead.rows} /> : <PreviewRows layout={layout} part="before" />}
    </>
  );
  const required = [v.requirePhone ? 'celular' : '', v.requireDocument ? 'CPF' : ''].filter(Boolean);
  const images = [v.imageUrl ? 'Com foto' : preview.imageUrl ? 'Foto do produto' : 'Sem foto', v.bannerUrl ? 'com banner' : 'sem banner'].join(' · ');
  const section = (id: string) => ({ open: open === id, onToggle: () => setOpen((o) => (o === id ? '' : id)) });

  return (
    <div className="ed">
      <Link className="ed-back" href={back.href}>← {back.label}</Link>
      <header className="ed-head">
        <div className="ed-title">
          <h1>{link.name}</h1>
          <p>{brl(preview.priceCents)}{link.active ? '' : ' · Link desativado'}</p>
        </div>
        <div className="ed-actions">
          <CopyButton text={link.url} label="Copiar link" className="btn" />
          {link.active ? <a className="btn" href={`/l/${link.id}`} target="_blank" rel="noreferrer">Ver checkout</a> : null}
          <button type="button" className="btn-primary" onClick={doSave} disabled={!canEdit || saving || !dirty}>{saving ? 'Salvando…' : 'Salvar'}</button>
        </div>
        {msg || dirty ? (
          <p className={`ed-status${msg ? (msg.ok ? ' ok' : ' err') : ''}`} role="status">{msg ? msg.text : 'Você tem alterações não salvas.'}</p>
        ) : null}
      </header>
      {!canEdit ? <p className="small">Disponível após a aprovação do cadastro.</p> : null}

      <div className="ed-body">
        <div className="ed-sections">
          <Section title="Foto e banner (opcional)" hint={images} {...section('imagens')}>
            <ImageField
              label="Foto do produto (opcional)"
              hint={!v.imageUrl && preview.imageUrl ? 'Usando a imagem do produto. Escolha outra só para este checkout.' : 'Aparece ao lado do nome e do preço. Quadrada fica melhor.'}
              value={v.imageUrl}
              fallback={preview.imageUrl}
              onChange={(imageUrl) => set({ imageUrl })}
              upload={upload}
              disabled={!canEdit}
            />
            <ImageField
              label="Banner (opcional)"
              hint="Imagem larga no topo da página. Ideal: 1200 × 400."
              wide
              value={v.bannerUrl}
              onChange={(bannerUrl) => set({ bannerUrl })}
              upload={upload}
              disabled={!canEdit}
            />
          </Section>

          <Section title="Textos" hint="Título, mensagem e agradecimento" {...section('textos')}>
            <label>Título no checkout<input maxLength={80} value={v.headline} onChange={(e) => set({ headline: e.target.value })} placeholder={link.name} /></label>
            <label>Mensagem de apoio<textarea rows={2} maxLength={240} value={v.message} onChange={(e) => set({ message: e.target.value })} placeholder="Acesso liberado logo após o pagamento." /></label>
            <label>Mensagem depois do pagamento<textarea rows={2} maxLength={240} value={v.successMessage} onChange={(e) => set({ successMessage: e.target.value })} placeholder="Obrigado! Verifique seu e-mail." /></label>
          </Section>

          <Section title="Cor" hint={layout ? 'Definida em Montar página' : v.accentColor ? 'Cor escolhida para este checkout' : 'Cor da marca'} swatch={layout ? layout.theme.accent : accent} {...section('visual')}>
            {layout ? (
              <p className="ed-note">As cores deste checkout são definidas em <Link href={`/dashboard/checkout/${link.id}/construtor`}>Montar página</Link>.</p>
            ) : (
              <div className="ed-field">
                <span>Cor de destaque</span>
                <div className="ed-swatches">
                  <button type="button" className={v.accentColor ? '' : 'on'} onClick={() => set({ accentColor: '' })}>Cor da marca</button>
                  {SWATCHES.map((c) => (
                    <button key={c} type="button" className={`ed-swatch${v.accentColor.toLowerCase() === c.toLowerCase() ? ' on' : ''}`} style={{ background: c }} onClick={() => set({ accentColor: c })} aria-label={`Usar a cor ${c}`} />
                  ))}
                  <label className="ed-pick" title="Escolher outra cor">
                    <input type="color" value={accent} onChange={(e) => set({ accentColor: e.target.value })} aria-label="Escolher outra cor" />
                    Outra
                  </label>
                </div>
              </div>
            )}
          </Section>

          {preview.physical ? (
            <Section title="Aviso, desconto no Pix e brinde" hint={[v.pixPercent ? `${v.pixPercent}% no Pix` : 'Sem desconto', perks.gift ? 'com brinde' : 'sem brinde'].join(' · ')} {...section('vantagens')}>
              <label>Aviso no topo do checkout (opcional)<input maxLength={90} value={v.notice} onChange={(e) => set({ notice: e.target.value })} placeholder="Troca grátis em até 30 dias" /></label>
              <label>Desconto no Pix (%)<input type="number" min={0} max={50} value={v.pixPercent} onChange={(e) => set({ pixPercent: Math.max(0, Math.min(50, Math.floor(Number(e.target.value)) || 0)) })} /></label>
              <p className="ed-note">Sai do valor que você recebe. Deixe 0 para não dar desconto.</p>
              <Toggle label="Brinde por valor" hint="O comprador vê quanto falta para ganhar. Você envia junto com o pedido." checked={v.giftTitle !== '' || v.giftFrom !== ''} onChange={(on) => set(on ? { giftTitle: 'Brinde surpresa', giftFrom: ((preview.priceCents * 2) / 100).toFixed(2).replace('.', ',') } : { giftTitle: '', giftFrom: '', giftPhoto: '' })} />
              {v.giftTitle !== '' || v.giftFrom !== '' ? (
                <>
                  <div className="ed-pair">
                    <label>A partir de (R$)<input inputMode="decimal" value={v.giftFrom} onChange={(e) => set({ giftFrom: e.target.value })} placeholder="300,00" /></label>
                    <label>Brinde<input maxLength={60} value={v.giftTitle} onChange={(e) => set({ giftTitle: e.target.value })} placeholder="Necessaire" /></label>
                  </div>
                  <ImageField label="Foto do brinde (opcional)" hint="Aparece no resumo do pedido." value={v.giftPhoto} onChange={(giftPhoto) => set({ giftPhoto })} upload={upload} disabled={!canEdit} />
                </>
              ) : null}
            </Section>
          ) : null}

          <Section
            title="Urgência e confiança"
            hint={[v.timerMinutes ? `Contador de ${v.timerMinutes} min` : 'Sem contador', v.guaranteeDays ? `garantia de ${v.guaranteeDays} dias` : 'sem garantia'].join(' · ')}
            {...section('conversao')}
          >
            <Toggle label="Contador de oferta" hint="Uma barra no topo com o tempo da oferta." checked={v.timerMinutes > 0} onChange={(on) => set({ timerMinutes: on ? 15 : 0 })} />
            {v.timerMinutes > 0 ? (
              <div className="ed-pair">
                <label>Minutos<input type="number" min={1} max={120} value={v.timerMinutes} onChange={(e) => set({ timerMinutes: Math.max(1, Math.min(120, Math.floor(Number(e.target.value)) || 1)) })} /></label>
                <label>Texto<input maxLength={80} value={v.timerText} onChange={(e) => set({ timerText: e.target.value })} placeholder="Oferta por tempo limitado" /></label>
              </div>
            ) : null}
            <div className="ed-field">
              <span>Selo de garantia</span>
              <Seg className="ed-chips" role="group" aria-label="Selo de garantia">
                {[...new Set([...GUARANTEES, v.guaranteeDays])].sort((a, b) => a - b).map((d) => (
                  <button key={d} type="button" className={v.guaranteeDays === d ? 'on' : ''} aria-pressed={v.guaranteeDays === d} onClick={() => set({ guaranteeDays: d })}>{d ? `${d} dias` : 'Sem selo'}</button>
                ))}
              </Seg>
              {!v.guaranteeDays && productGuarantee ? <small>O produto tem garantia de {productGuarantee} dias, então o selo aparece com esse prazo.</small> : null}
            </div>
            <Toggle
              label="Compras nas últimas 24 horas"
              hint={salesCount ? 'Mostra o número real de compradores.' : 'Mostra o número real. Só aparece quando houver venda.'}
              checked={v.showSalesCount}
              onChange={(on) => set({ showSalesCount: on })}
            />
          </Section>

          <Section title="Depoimentos" hint={testimonials.length ? `${testimonials.length} de 3` : 'Nenhum'} {...section('depoimentos')}>
            <p className="ed-note">Use depoimentos reais de clientes.</p>
            {v.testimonials.map((t, i) => {
              const patch = (p: Partial<CheckoutTestimonial>) => set({ testimonials: v.testimonials.map((x, j) => (j === i ? { ...x, ...p } : x)) });
              return (
                <div className="ed-item" key={i}>
                  <div className="spread">
                    <strong>Depoimento {i + 1}</strong>
                    <button type="button" className="ed-link" onClick={() => set({ testimonials: v.testimonials.filter((_, j) => j !== i) })}>Remover</button>
                  </div>
                  <label>Nome<input maxLength={40} value={t.name} onChange={(e) => patch({ name: e.target.value })} placeholder="Ana S." /></label>
                  <label>Texto<textarea rows={2} maxLength={240} value={t.text} onChange={(e) => patch({ text: e.target.value })} placeholder="O que a pessoa disse" /></label>
                </div>
              );
            })}
            {v.testimonials.length < 3 ? <button type="button" className="btn" onClick={() => set({ testimonials: [...v.testimonials, { name: '', text: '' }] })}>+ Adicionar depoimento</button> : null}
          </Section>

          <Section title="Dados do comprador" hint={required.length ? `Nome, e-mail e ${required.join(' e ')}` : 'Só nome e e-mail obrigatórios'} {...section('campos')}>
            <Toggle label="Celular obrigatório" hint="Necessário para recuperar a venda pelo WhatsApp." checked={v.requirePhone} onChange={(on) => set({ requirePhone: on })} />
            <Toggle label="CPF obrigatório" hint="Peça só se precisar: cada campo a mais reduz as vendas." checked={v.requireDocument} onChange={(on) => set({ requireDocument: on })} />
            {back.store ? <p className="small muted">Seu site já pede estes dados? <Link href={back.store}>Use os dados da loja própria</Link> e o checkout não pergunta de novo.</p> : null}
          </Section>

          <Section title="Order bump" hint={preview.bumps.length ? `${preview.bumps.length} ${preview.bumps.length === 1 ? 'oferta' : 'ofertas'}` : 'Nenhuma oferta extra'} {...section('bump')}>
            <Bumps bumps={preview.bumps} canEdit={canEdit} add={addBump} remove={removeBump} upload={upload} onDone={() => router.refresh()} />
          </Section>
        </div>

        <Preview device={device} setDevice={setDevice} linkId={link.id} width={preview.physical ? WIDE_WIDTH : DESKTOP_WIDTH}>
          <div
            className={`bd-canvas ck${theme?.mode === 'light' ? ' ck-light' : ''}${device === 'mobile' ? ' ck-m' : ''}`}
            style={(theme ? themeVars(theme) : { '--ck-accent': accent, '--orange': accent }) as CSSProperties}
          >
            {preview.physical ? null : (
              <>
                {v.timerMinutes > 0 ? <div className="ck-timer"><span>{v.timerText || 'Oferta por tempo limitado'}</span><b>{String(v.timerMinutes).padStart(2, '0')}:00</b></div> : null}
                <div className="ck-top">
                  <StoreBrand name={brand.name} logo={brand.logo} accent={accent} />
                  <span className="ck-secure">🔒 Ambiente seguro</span>
                </div>
                {intro}
              </>
            )}
            <CheckoutForm
              {...preview}
              imageUrl={safeUrl(v.imageUrl) || preview.imageUrl}
              physical={physical}
              perks={perks}
              timer={v.timerMinutes > 0 ? { storage: `ath_ed_${link.id}_${v.timerMinutes}`, minutes: v.timerMinutes, text: v.timerText } : (lead?.timer ?? null)}
              top={intro}
              bottom={<PreviewRows layout={layout} part="after" />}
              accent={accent}
              title={v.headline.trim() || link.name}
              message={v.message.trim() || null}
              guaranteeDays={v.guaranteeDays || productGuarantee}
              testimonials={testimonials}
              salesCount={v.showSalesCount && salesCount ? salesCount : null}
              requirePhone={v.requirePhone}
              requireDocument={v.requireDocument}
              bumpStyle={layout?.theme.bump ?? 'destaque'}
              pay={noPay}
              previewCoupon={noCoupon}
            />
            {preview.physical ? null : <PreviewRows layout={layout} part="after" />}
          </div>
        </Preview>
      </div>
    </div>
  );
}

function PreviewRows({ layout, part }: { layout: Layout | null; part: 'before' | 'after' }) {
  const rows = useMemo(() => {
    if (!layout) return [];
    const at = layout.rows.findIndex((r) => r.kind === 'checkout');
    return part === 'before' ? layout.rows.slice(0, at) : layout.rows.slice(at + 1);
  }, [layout, part]);
  return rows.length ? <RowsView rows={rows} /> : null;
}

/** Moldura da prévia. No modo computador, a página inteira é reduzida para caber na coluna. */
function Preview({ device, setDevice, linkId, width, children }: { device: 'mobile' | 'desktop'; setDevice: (d: 'mobile' | 'desktop') => void; linkId: string; width: number; children: ReactNode }) {
  const stage = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const fit = () => setZoom(device === 'desktop' ? Math.min(1, el.clientWidth / width) : 1);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [device, width]);
  return (
    <aside className="ed-preview" aria-label="Prévia do checkout">
      <div className="ed-preview-bar">
        <Seg className="ed-chips" role="group" aria-label="Aparelho da prévia">
          <button type="button" className={device === 'mobile' ? 'on' : ''} aria-pressed={device === 'mobile'} onClick={() => setDevice('mobile')}>Celular</button>
          <button type="button" className={device === 'desktop' ? 'on' : ''} aria-pressed={device === 'desktop'} onClick={() => setDevice('desktop')}>Computador</button>
        </Seg>
        <Link className="btn btn-sm" href={`/dashboard/checkout/${linkId}/construtor`}>Montar página</Link>
      </div>
      <div className={`ed-stage ${device}`} ref={stage}>
        <div className="bd-inert" inert style={device === 'desktop' ? { width, zoom } : undefined}>{children}</div>
      </div>
    </aside>
  );
}

function Section({ title, hint, swatch, open, onToggle, children }: { title: string; hint: string; swatch?: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <section className={`ed-sec${open ? ' open' : ''}`}>
      <button type="button" className="ed-sec-head" aria-expanded={open} onClick={onToggle}>
        <span><strong>{title}</strong><small>{hint}</small></span>
        {swatch ? <i className="ed-dot" style={{ background: swatch }} aria-hidden="true" /> : null}
        <b aria-hidden="true">›</b>
      </button>
      {open ? <div className="ed-sec-body">{children}</div> : null}
    </section>
  );
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="toggle-row">
      <span><strong>{label}</strong><small>{hint}</small></span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

function Bumps({ bumps, canEdit, add, remove, upload, onDone }: {
  bumps: CheckoutProps['bumps'];
  canEdit: boolean;
  add: (title: string, description: string, amount: string, photo: string) => Promise<Result>;
  remove: (id: string) => Promise<Result>;
  upload: UploadImage;
  onDone: () => void;
}) {
  const [form, setForm] = useState<{ title: string; amount: string; description: string; photo: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const run = (task: () => Promise<Result>, after?: () => void) => {
    setError(null);
    start(async () => {
      const r = await task();
      if (!r.ok) return setError(r.error);
      after?.();
      onDone();
    });
  };
  return (
    <>
      <p className="ed-note">Uma oferta extra que o comprador marca com um clique. O valor entra no mesmo Pix. Ela é salva na hora.</p>
      {bumps.map((b) => (
        <div className="ed-item ed-bump" key={b.id}>
          <div><strong>{b.title}</strong><small>+{brl(b.amountCents)}{b.description ? ` · ${b.description}` : ''}</small></div>
          <button type="button" className="ed-link" disabled={busy || !canEdit} onClick={() => run(() => remove(b.id))}>Remover</button>
        </div>
      ))}
      {form ? (
        <div className="ed-item">
          <label>Título<input autoFocus maxLength={80} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Garantia estendida" /></label>
          <label>Valor adicional (R$)<input inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="19,90" /></label>
          <label>Descrição (opcional)<input maxLength={240} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
          <ImageField label="Foto (opcional)" hint="Aparece ao lado da oferta." value={form.photo} onChange={(photo) => setForm((f) => (f ? { ...f, photo } : f))} upload={upload} />
          <div className="row">
            <button type="button" className="btn-primary" disabled={busy || !form.title.trim() || !form.amount.trim()} onClick={() => run(() => add(form.title, form.description, form.amount, form.photo), () => setForm(null))}>{busy ? 'Adicionando…' : 'Adicionar oferta'}</button>
            <button type="button" className="btn" onClick={() => { setForm(null); setError(null); }}>Cancelar</button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn" disabled={!canEdit} onClick={() => setForm({ title: '', amount: '', description: '', photo: '' })}>+ Adicionar oferta</button>
      )}
      {error ? <p className="ed-status err" role="alert">{error}</p> : null}
    </>
  );
}
