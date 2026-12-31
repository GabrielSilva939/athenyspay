/**
 * Porta do banco: roda na Cloudflare, ao lado do D1, e só responde ao servidor do site.
 *
 * O site chegava ao banco pela API da Cloudflare: perto de 0,4 s por ida e no máximo 1.200 idas a cada 5 minutos.
 * Aqui o banco está ligado direto (binding DB), sem essa volta e sem esse limite.
 *
 * Configuração do Worker: binding D1 com o nome DB e segredo DB_KEY (o mesmo DB_WORKER_KEY do site, 32 letras ou mais).
 * Relógio (Cron Trigger `* * * * *`): a cada minuto pede ao site para conferir os Pix em aberto. Variável SITE_URL com o endereço do site.
 * Quem chega sem a chave recebe 404 vazio. Consulta e dado de cliente nunca vão para o registro.
 */
const MAX_READS = 50;
const encoder = new TextEncoder();

/** Compara os resumos inteiros, para o tempo da resposta não dizer quantas letras da chave estão certas. */
async function sameKey(given, expected) {
  const [a, b] = (await Promise.all([given, expected].map((v) => crypto.subtle.digest('SHA-256', encoder.encode(v))))).map((d) => new Uint8Array(d));
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const isQuery = (q) => !!q && typeof q.sql === 'string' && q.sql.trim() !== '' && (q.params === undefined || Array.isArray(q.params));

export default {
  async fetch(request, env) {
    const hidden = new Response(null, { status: 404 });
    const key = typeof env.DB_KEY === 'string' ? env.DB_KEY : '';
    const given = (request.headers.get('authorization') || '').replace(/^Bearer /, '');
    if (request.method !== 'POST' || key.length < 32 || !given || !(await sameKey(given, key))) return hidden;

    const body = await request.json().catch(() => null);
    const many = Array.isArray(body?.batch);
    const queries = many ? body.batch : [body];
    if (!queries.length || queries.length > MAX_READS || !queries.every(isQuery)) return json({ success: false, errors: [{ message: 'Pedido inválido' }] }, 400);

    try {
      const prepared = queries.map((q) => env.DB.prepare(q.sql).bind(...(q.params ?? [])));
      const result = many ? await env.DB.batch(prepared) : [await prepared[0].all()];
      return json({ success: true, result: result.map((r) => ({ results: r.results ?? [], meta: r.meta })) });
    } catch (err) {
      const message = String(err?.message ?? err);
      // Erro da própria consulta é 400 (repetir não adianta). Banco ocupado ou fora é 503.
      const ofQuery = /SQLITE_(ERROR|CONSTRAINT|MISMATCH|RANGE|AUTH|TOOBIG)|syntax error|no such (table|column|function)|constraint failed|too many|D1_TYPE_ERROR|Wrong number of parameter/i.test(message);
      return json({ success: false, errors: [{ message }] }, ofQuery ? 400 : 503);
    }
  },

  async scheduled(_event, env) {
    if (!env.SITE_URL || !env.DB_KEY) return;
    const hmac = await crypto.subtle.importKey('raw', encoder.encode(env.DB_KEY.trim()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mark = new Uint8Array(await crypto.subtle.sign('HMAC', hmac, encoder.encode('relogio:pagamentos')));
    const pass = [...mark].map((b) => b.toString(16).padStart(2, '0')).join('');
    const res = await fetch(new URL('/api/cron/pagamentos', env.SITE_URL), { method: 'POST', redirect: 'manual', headers: { authorization: `Bearer ${pass}` } });
    if (!res.ok) throw new Error(`O site respondeu ${res.status} ao relógio`);
  },
};
