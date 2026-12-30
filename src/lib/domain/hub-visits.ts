import { db } from '../db';
import { AppError, addMinutes, formatDateTime, nowIso, sha256 } from '../util';
import { allowedAdminIds } from './admins';
import { audit } from './audit';
import { alertAdmins, deviceName, type EntryContext } from './hub';

/**
 * Quem está na tela de entrada do painel. A página avisa a cada 5 segundos enquanto está aberta e visível.
 * Uma visita bloqueada recebe a página de endereço que não existe, inclusive na tela que já estava aberta.
 */
export const BEAT_SECONDS = 5;
const LIVE_SECONDS = 14;
const KEEP_DAYS = 90;
const MAX_NEW_PER_HOUR = { place: 10, total: 200 };

export interface VisitExtras { model?: string; system?: string; screen?: string; lat?: number | null; lon?: number | null }

interface VisitRow {
  id: string; ip: string | null; user_agent: string | null; model: string | null; system: string | null; screen: string | null;
  place: string | null; lat: number | null; lon: number | null; visits: number; away: number;
  here_since: string; first_seen_at: string; last_seen_at: string; blocked_at: string | null;
}

/** O que a tela mostra, já escrito. Não leva o identificador inteiro do navegador. */
export interface VisitView {
  id: string;
  device: string;
  screen: string | null;
  ip: string | null;
  place: string | null;
  map: string | null;
  live: boolean;
  /** Há quantos segundos está na tela, sem sair. */
  seconds: number;
  first: string;
  last: string;
  count: number;
  blocked: boolean;
  /** Nome de quem já entrou por este navegador e ainda tem acesso. */
  known: string | null;
  /** Último e-mail digitado sem conseguir entrar, e quantas vezes errou. */
  tried: string | null;
  misses: number;
}

const visitId = (ctx: EntryContext) => ctx.device ?? sha256(`${ctx.ip}|${ctx.userAgent}`);
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[^\p{L}\p{N} .,()/_+-]/gu, '').trim().slice(0, max) || null : null);

/** Pessoas com acesso que já entraram por este navegador. Elas nunca são bloqueadas. */
async function knownNames(devices: string[]): Promise<Map<string, string>> {
  const ids = await allowedAdminIds();
  if (!devices.length || !ids.length) return new Map();
  const marks = (n: number) => Array(n).fill('?').join(', ');
  const rows = await db().all<{ device: string; name: string }>(
    `SELECT DISTINCT e.device, u.name FROM admin_entries e JOIN users u ON u.id = e.user_id
      WHERE e.result = 'ok' AND e.device IN (${marks(devices.length)}) AND e.user_id IN (${marks(ids.length)})`, [...devices, ...ids]);
  return new Map(rows.map((r) => [r.device, r.name]));
}

export async function isBlocked(ctx: EntryContext): Promise<boolean> {
  const hit = await db().first(
    'SELECT id FROM admin_visits WHERE blocked_at IS NOT NULL AND (id = ? OR (block_ip = 1 AND ip = ?)) LIMIT 1', [visitId(ctx), ctx.ip]);
  return !!hit && !(ctx.device && (await knownNames([ctx.device])).size);
}

/** Um sinal da tela de entrada. Devolve falso quando a visita está bloqueada. */
export async function recordVisit(ctx: EntryContext, extras: VisitExtras): Promise<boolean> {
  if (await isBlocked(ctx)) return false;
  const id = visitId(ctx);
  const now = nowIso();
  const before = await db().first<{ last_seen_at: string; away: number }>('SELECT last_seen_at, away FROM admin_visits WHERE id = ?', [id]);
  const details = [clean(extras.model, 60), clean(extras.system, 40), clean(extras.screen, 20)];
  if (before) {
    const gap = Date.now() - Date.parse(before.last_seen_at);
    if (gap < 2_000 && !before.away) return true;
    await db().run(
      `UPDATE admin_visits SET last_seen_at = ?, away = 0, here_since = CASE WHEN ? THEN ? ELSE here_since END, visits = visits + ?, ip = ?, user_agent = ?, place = ?, lat = ?, lon = ?,
              model = COALESCE(?, model), system = COALESCE(?, system), screen = COALESCE(?, screen) WHERE id = ?`,
      [now, before.away || gap > LIVE_SECONDS * 1000 ? 1 : 0, now, gap > 30 * 60_000 ? 1 : 0, ctx.ip, ctx.userAgent?.slice(0, 300) ?? null, ctx.place, extras.lat ?? null, extras.lon ?? null, ...details, id]);
    if (gap <= 60 * 60_000) return true;
  } else {
    // Ninguém enche a lista (nem o banco) trocando de cookie sem parar.
    const recent = await db().first<{ here: number | null; total: number }>('SELECT SUM(ip IS ?) AS here, COUNT(*) AS total FROM admin_visits WHERE first_seen_at > ?', [ctx.ip, addMinutes(-60)]);
    if (Number(recent?.here ?? 0) >= MAX_NEW_PER_HOUR.place || Number(recent?.total ?? 0) >= MAX_NEW_PER_HOUR.total) return true;
    await db().run('DELETE FROM admin_visits WHERE blocked_at IS NULL AND last_seen_at < ?', [addMinutes(-KEEP_DAYS * 1440)]);
    await db().run(
      `INSERT OR IGNORE INTO admin_visits (id, ip, user_agent, model, system, screen, place, lat, lon, visits, here_since, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
      [id, ctx.ip, ctx.userAgent?.slice(0, 300) ?? null, ...details, ctx.place, extras.lat ?? null, extras.lon ?? null, now, now, now]);
  }
  // Quem já entrou antes não gera aviso na tela de senha: a entrada em si já avisa.
  if (!(await knownNames([id])).size) {
    const who = [visitDevice({ model: details[0], system: details[1], user_agent: ctx.userAgent }), ctx.place].filter(Boolean).join(', ');
    await alertAdmins('Alguém abriu a tela do /hub', `${who}. Abra Segurança para ver e bloquear.`, 'visita');
  }
  return true;
}

/** Fechou a aba ou saiu dela: some do ao vivo na hora. */
export async function leaveVisit(ctx: EntryContext): Promise<void> {
  await db().run('UPDATE admin_visits SET away = 1 WHERE id = ?', [visitId(ctx)]);
}

/** "SM-S918B, Chrome no Android 15", com o que o navegador informar. */
export function visitDevice(v: { model: string | null; system: string | null; user_agent: string | null }): string {
  const base = deviceName(v.user_agent);
  // "iPhone 16.0" pareceria o modelo do aparelho.
  if (v.system?.startsWith('iOS')) return `${base}, ${v.system}`;
  const version = v.system?.match(/[\d.]+$/)?.[0];
  return [v.model, version ? `${base} ${version}` : base].filter(Boolean).join(', ');
}

export async function listVisits(limit = 30): Promise<VisitView[]> {
  const rows = await db().all<VisitRow>('SELECT * FROM admin_visits ORDER BY last_seen_at DESC LIMIT ?', [limit]);
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [known, tries] = await Promise.all([
    knownNames(ids),
    db().all<{ device: string; email: string; n: number }>(
      `SELECT device, email, MAX(created_at) AS at, COUNT(*) AS n FROM admin_entries WHERE result IN ('senha', 'codigo', 'sem_acesso') AND device IN (${ids.map(() => '?').join(', ')}) GROUP BY device`, ids),
  ]);
  const now = Date.now();
  return rows.map((r) => {
    const t = tries.find((x) => x.device === r.id);
    return {
      id: r.id.slice(0, 16), device: visitDevice(r), screen: r.screen, ip: r.ip, place: r.place,
      map: r.lat !== null && r.lon !== null ? `https://www.google.com/maps?q=${r.lat},${r.lon}&z=11` : null,
      live: !r.blocked_at && !r.away && Date.parse(r.last_seen_at) > now - LIVE_SECONDS * 1000,
      seconds: Math.max(0, Math.round((now - Date.parse(r.here_since)) / 1000)),
      first: formatDateTime(r.first_seen_at), last: formatDateTime(r.last_seen_at), count: Number(r.visits),
      blocked: !!r.blocked_at, known: known.get(r.id) ?? null, tried: t?.email ?? null, misses: Number(t?.n ?? 0),
    };
  });
}

/** Bloqueia o navegador e a internet dele. A internet fica de fora quando alguém com acesso também entra por ela. */
export async function blockVisit(actorId: string, publicId: string): Promise<{ ip: boolean }> {
  const v = await findVisit(publicId);
  if ((await knownNames([v.id])).size) throw new AppError('Este aparelho é de quem tem acesso. Para tirar a pessoa, use Quem tem acesso.', 409, 'known_device');
  const ids = await allowedAdminIds();
  const ours = !v.ip || !!(await db().first(
    `SELECT id FROM admin_entries WHERE result = 'ok' AND ip = ? AND created_at > ? AND user_id IN (${ids.map(() => '?').join(', ')}) LIMIT 1`, [v.ip, addMinutes(-30 * 1440), ...ids]));
  await db().run('UPDATE admin_visits SET blocked_at = ?, blocked_by = ?, block_ip = ? WHERE id = ?', [nowIso(), actorId, ours ? 0 : 1, v.id]);
  await audit({ actorType: 'admin', actorId, action: 'admin.visit_blocked', target: publicId, details: { ip: v.ip, place: v.place } });
  return { ip: !ours };
}

export async function unblockVisit(actorId: string, publicId: string): Promise<void> {
  const v = await findVisit(publicId);
  await db().run('UPDATE admin_visits SET blocked_at = NULL, blocked_by = NULL, block_ip = 0 WHERE id = ?', [v.id]);
  await audit({ actorType: 'admin', actorId, action: 'admin.visit_unblocked', target: publicId });
}

async function findVisit(publicId: string): Promise<{ id: string; ip: string | null; place: string | null }> {
  const v = /^[0-9a-f]{16}$/.test(publicId) ? await db().first<{ id: string; ip: string | null; place: string | null }>('SELECT id, ip, place FROM admin_visits WHERE substr(id, 1, 16) = ?', [publicId]) : null;
  if (!v) throw new AppError('Esta visita não está mais na lista.', 404, 'not_found');
  return v;
}
