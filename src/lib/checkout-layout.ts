/**
 * Modelo do construtor de checkout (sem dependências de servidor: usado no painel e no checkout público).
 * O layout é uma lista de linhas; cada linha tem 1, 2 ou 3 colunas com componentes.
 * A linha especial "checkout" é o formulário de pagamento e não pode ser removida.
 */

export type BlockType = 'text' | 'image' | 'advantages' | 'seal' | 'header' | 'list' | 'timer' | 'testimonial' | 'video';

export type Block =
  | { id: string; type: 'text'; text: string; size: 'sm' | 'md' | 'lg' | 'xl'; align: 'left' | 'center' | 'right'; color: string; bg: string; bold: boolean }
  | { id: string; type: 'image'; url: string; link: string; rounded: boolean }
  | { id: string; type: 'advantages'; title: string; items: string[] }
  | { id: string; type: 'seal'; kind: 'guarantee' | 'secure' | 'privacy' | 'satisfaction'; title: string; text: string }
  | { id: string; type: 'header'; url: string; title: string; subtitle: string }
  | { id: string; type: 'list'; title: string; items: string[]; style: 'check' | 'number' | 'dot' }
  | { id: string; type: 'timer'; minutes: number; text: string; bg: string; color: string }
  | { id: string; type: 'testimonial'; photo: string; name: string; text: string; stars: number }
  | { id: string; type: 'video'; url: string };

export type Row = { id: string; kind: 'checkout' } | { id: string; kind: 'row'; cols: 1 | 2 | 3; cells: Block[][] };

export type BumpStyle = 'destaque' | 'classico' | 'brasa' | 'bolha';

export interface Theme {
  mode: 'dark' | 'light';
  accent: string;
  text: string;
  muted: string;
  bg: string;
  panel: string;
  border: string;
  bump: BumpStyle;
  notifications: boolean;
  chat: boolean;
}

export interface Layout {
  version: 1;
  rows: Row[];
  theme: Theme;
}

export const DARK_THEME: Theme = {
  mode: 'dark',
  accent: '#d9a84e',
  text: '#efe9dd',
  muted: '#a59f93',
  bg: '#0a0a0b',
  panel: '#121214',
  border: '#26262a',
  bump: 'destaque',
  notifications: false,
  chat: false,
};

export const LIGHT_THEME: Theme = {
  ...DARK_THEME,
  mode: 'light',
  accent: '#a8781f',
  text: '#1f1f1f',
  muted: '#6f6f6f',
  bg: '#f4f3f0',
  panel: '#ffffff',
  border: '#e3e1dc',
};

export const DEFAULT_LAYOUT: Layout = { version: 1, rows: [{ id: 'checkout', kind: 'checkout' }], theme: DARK_THEME };

/** Tema do checkout: o que a loja montou ou, em produto físico, o claro com a cor de destaque da loja. */
export function checkoutTheme(layout: Layout | null, physical: boolean, accent: string): Theme | null {
  if (layout) return layout.theme;
  return physical ? { ...LIGHT_THEME, accent } : null;
}

export type BarTimer = { storage: string; minutes: number; text: string; bg?: string; color?: string };

/** Contador posto como primeira linha em "Montar página": no produto físico ele vira a barra do topo. */
export function takeLeadTimer(rows: Row[]): { timer: BarTimer | null; rows: Row[] } {
  const [first, ...rest] = rows;
  const only = first?.kind === 'row' && first.cols === 1 && first.cells[0]?.length === 1 ? first.cells[0][0] : null;
  if (only?.type !== 'timer') return { timer: null, rows };
  return { timer: { storage: `ath_tb_${only.id}`, minutes: only.minutes, text: only.text, bg: only.bg, color: only.color }, rows: rest };
}

export const BLOCK_LABELS: Record<BlockType, string> = {
  text: 'Texto',
  image: 'Imagem',
  advantages: 'Vantagens',
  seal: 'Selo',
  header: 'Header',
  list: 'Lista',
  timer: 'Cronômetro',
  testimonial: 'Depoimento',
  video: 'Vídeo',
};

export const SEAL_LABELS: Record<'guarantee' | 'secure' | 'privacy' | 'satisfaction', string> = {
  guarantee: 'Garantia',
  secure: 'Compra segura',
  privacy: 'Privacidade',
  satisfaction: 'Satisfação',
};

export const BUMP_LABELS: Record<BumpStyle, { title: string; text: string }> = {
  destaque: { title: 'Destaque', text: 'Faixa da chamada no topo e borda tracejada.' },
  classico: { title: 'Clássico', text: 'Barra de cabeçalho com a chamada e caixa de seleção.' },
  brasa: { title: 'Brasa', text: 'Card limpo, seleção junto da chamada e preço à direita.' },
  bolha: { title: 'Bolha', text: 'Card arredondado com interruptor.' },
};

let seq = 0;
export function newBlockId(): string {
  seq += 1;
  return `b${Date.now().toString(36)}${seq.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function newBlock(type: BlockType): Block {
  const id = newBlockId();
  switch (type) {
    case 'text':
      return { id, type, text: 'Escreva aqui a sua chamada', size: 'lg', align: 'center', color: '', bg: '', bold: true };
    case 'image':
      return { id, type, url: '', link: '', rounded: true };
    case 'advantages':
      return { id, type, title: 'O que você recebe', items: ['Acesso imediato', 'Suporte direto com o produtor', 'Atualizações sem custo'] };
    case 'seal':
      return { id, type, kind: 'secure', title: 'Compra 100% segura', text: 'Seus dados protegidos de ponta a ponta.' };
    case 'header':
      return { id, type, url: '', title: 'Seu produto', subtitle: 'Uma frase curta sobre a transformação que ele entrega' };
    case 'list':
      return { id, type, title: 'Conteúdo', items: ['Módulo 1', 'Módulo 2', 'Módulo 3'], style: 'check' };
    case 'timer':
      return { id, type, minutes: 15, text: 'Oferta por tempo limitado', bg: '', color: '' };
    case 'testimonial':
      return { id, type, photo: '', name: 'Nome do cliente', text: 'Escreva aqui um depoimento real de quem já comprou.', stars: 5 };
    case 'video':
      return { id, type, url: '' };
  }
}

/* ----------------------------- Validação (servidor e cliente) ----------------------------- */

const HEX = /^#[0-9a-fA-F]{6}$/;
const s = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const color = (v: unknown, fallback: string) => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : fallback);
const optColor = (v: unknown) => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : '');
const pick = <T extends string | number>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);
const id = (v: unknown) => (typeof v === 'string' && /^[a-z0-9]{3,40}$/i.test(v) ? v : newBlockId());

/** Só aceita https (e caminho da própria plataforma para imagens enviadas). */
export function safeUrl(v: unknown): string {
  if (typeof v !== 'string' || !v.trim()) return '';
  const t = v.trim().slice(0, 500);
  if (/^\/api\/public\/[\w/-]+(\?v=\d+)?$/.test(t)) return t;
  try {
    const u = new URL(t);
    return u.protocol === 'https:' ? u.toString() : '';
  } catch {
    return '';
  }
}

function items(v: unknown): string[] {
  return Array.isArray(v) ? v.map((x) => s(x, 120).trim()).filter(Boolean).slice(0, 12) : [];
}

export function sanitizeBlock(raw: unknown): Block | null {
  if (!raw || typeof raw !== 'object') return null;
  const b = raw as Record<string, unknown>;
  const bid = id(b.id);
  switch (b.type) {
    case 'text':
      return {
        id: bid,
        type: 'text',
        text: s(b.text, 600),
        size: pick(b.size, ['sm', 'md', 'lg', 'xl'] as const, 'md'),
        align: pick(b.align, ['left', 'center', 'right'] as const, 'center'),
        color: optColor(b.color),
        bg: optColor(b.bg),
        bold: !!b.bold,
      };
    case 'image':
      return { id: bid, type: 'image', url: safeUrl(b.url), link: safeUrl(b.link), rounded: b.rounded !== false };
    case 'advantages':
      return { id: bid, type: 'advantages', title: s(b.title, 80), items: items(b.items) };
    case 'seal':
      return { id: bid, type: 'seal', kind: pick(b.kind, ['guarantee', 'secure', 'privacy', 'satisfaction'] as const, 'secure'), title: s(b.title, 60), text: s(b.text, 160) };
    case 'header':
      return { id: bid, type: 'header', url: safeUrl(b.url), title: s(b.title, 100), subtitle: s(b.subtitle, 200) };
    case 'list':
      return { id: bid, type: 'list', title: s(b.title, 80), items: items(b.items), style: pick(b.style, ['check', 'number', 'dot'] as const, 'check') };
    case 'timer': {
      const m = Number(b.minutes);
      return { id: bid, type: 'timer', minutes: Number.isInteger(m) && m >= 1 && m <= 120 ? m : 15, text: s(b.text, 80), bg: optColor(b.bg), color: optColor(b.color) };
    }
    case 'testimonial': {
      const st = Number(b.stars);
      return { id: bid, type: 'testimonial', photo: safeUrl(b.photo), name: s(b.name, 40), text: s(b.text, 300), stars: Number.isInteger(st) && st >= 0 && st <= 5 ? st : 5 };
    }
    case 'video':
      return { id: bid, type: 'video', url: safeUrl(b.url) };
    default:
      return null;
  }
}

export function sanitizeTheme(raw: unknown): Theme {
  const t = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const mode = pick(t.mode, ['dark', 'light'] as const, 'dark');
  const base = mode === 'light' ? LIGHT_THEME : DARK_THEME;
  return {
    mode,
    accent: color(t.accent, base.accent),
    text: color(t.text, base.text),
    muted: color(t.muted, base.muted),
    bg: color(t.bg, base.bg),
    panel: color(t.panel, base.panel),
    border: color(t.border, base.border),
    bump: pick(t.bump, ['destaque', 'classico', 'brasa', 'bolha'] as const, 'destaque'),
    notifications: !!t.notifications,
    chat: !!t.chat,
  };
}

export function sanitizeLayout(raw: unknown): Layout {
  const l = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rows: Row[] = [];
  let hasCheckout = false;
  for (const r of Array.isArray(l.rows) ? l.rows.slice(0, 30) : []) {
    if (!r || typeof r !== 'object') continue;
    const row = r as Record<string, unknown>;
    if (row.kind === 'checkout') {
      if (hasCheckout) continue;
      hasCheckout = true;
      rows.push({ id: 'checkout', kind: 'checkout' });
      continue;
    }
    const cols = pick(row.cols, [1, 2, 3] as const, 1);
    const cellsRaw = Array.isArray(row.cells) ? row.cells : [];
    const cells: Block[][] = Array.from({ length: cols }, (_, i) =>
      (Array.isArray(cellsRaw[i]) ? (cellsRaw[i] as unknown[]) : []).slice(0, 10).map(sanitizeBlock).filter((b): b is Block => !!b),
    );
    rows.push({ id: id(row.id), kind: 'row', cols, cells });
  }
  if (!hasCheckout) rows.push({ id: 'checkout', kind: 'checkout' });
  return { version: 1, rows, theme: sanitizeTheme(l.theme) };
}

export function parseLayout(json: string | null | undefined): Layout | null {
  if (!json) return null;
  try {
    return sanitizeLayout(JSON.parse(json));
  } catch {
    return null;
  }
}

/** Aceita link do YouTube, Vimeo ou arquivo .mp4 e devolve como deve ser exibido no checkout. */
export function videoEmbed(url: string | null): { type: 'iframe' | 'video'; src: string } | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, '');
    if (host === 'youtube.com' || host === 'm.youtube.com') {
      const id = u.searchParams.get('v') ?? u.pathname.match(/\/(?:shorts|embed)\/([\w-]{6,})/)?.[1];
      if (id && /^[\w-]{6,20}$/.test(id)) return { type: 'iframe', src: `https://www.youtube-nocookie.com/embed/${id}?rel=0` };
    }
    if (host === 'youtu.be') {
      const id = u.pathname.slice(1);
      if (/^[\w-]{6,20}$/.test(id)) return { type: 'iframe', src: `https://www.youtube-nocookie.com/embed/${id}?rel=0` };
    }
    if (host === 'vimeo.com') {
      // Vídeo não listado traz uma chave depois do número: sem ela, o Vimeo recusa.
      const [, id, hash] = u.pathname.match(/^\/(\d+)(?:\/([0-9a-f]{6,}))?/) ?? [];
      if (id) return { type: 'iframe', src: `https://player.vimeo.com/video/${id}${hash ? `?h=${hash}` : ''}` };
    }
    if (u.protocol === 'https:' && /\.mp4$/i.test(u.pathname)) return { type: 'video', src: u.toString() };
  } catch {
    /* inválido */
  }
  return null;
}


/** Variáveis de CSS do tema, aplicadas no contêiner do checkout. */
export function themeVars(t: Theme): Record<string, string> {
  return {
    '--ck-accent': t.accent,
    '--orange': t.accent,
    '--bg': t.bg,
    '--panel': t.panel,
    '--panel-2': t.mode === 'light' ? '#f3f2ef' : mix(t.panel, '#ffffff', 0.06),
    '--text': t.text,
    '--muted': t.muted,
    '--border': t.border,
    // Texto sobre a cor de destaque e a cor de destaque usada como texto, sempre legíveis.
    '--ck-on': inkOn(t.accent),
    '--ck-ink': t.mode === 'light' && luminance(t.accent) > 0.16 ? mix(t.accent, '#000000', luminance(t.accent) > 0.32 ? 0.45 : 0.25) : t.accent,
    colorScheme: t.mode,
  };
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Texto claro ou escuro sobre a cor da loja. */
export const inkOn = (accent: string): string => (luminance(accent) > 0.32 ? '#0a0a0b' : '#ffffff');

function mix(a: string, b: string, w: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return `#${x.map((v, i) => Math.round(v * (1 - w) + y[i] * w).toString(16).padStart(2, '0')).join('')}`;
}
