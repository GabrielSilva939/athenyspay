import fs from 'node:fs';
import path from 'node:path';
import { unsealRow } from './vault';

/**
 * Camada de banco única para o ChacalPay.
 * - Produção: Cloudflare D1 pelo Worker de cloudflare/banco (DB_WORKER_URL, DB_WORKER_KEY). Sem ele, pela API REST
 *   (CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_D1_DATABASE_ID, CLOUDFLARE_API_TOKEN), que é mais lenta e tem limite de pedidos.
 * - Desenvolvimento: SQLite local (DATABASE_PATH ou ./data/chacalpay.db).
 * Todas as operações são assíncronas para que os dois drivers tenham a mesma interface.
 */

export type Params = unknown[];

export interface Db {
  readonly driver: 'sqlite' | 'd1';
  all<T = any>(sql: string, params?: Params): Promise<T[]>;
  first<T = any>(sql: string, params?: Params): Promise<T | undefined>;
  run(sql: string, params?: Params): Promise<{ changes: number }>;
  exec(sql: string): Promise<void>;
}

function normalize(value: unknown): unknown {
  if (value === undefined) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  return value;
}

/** O D1 aceita no máximo 5 SELECTs juntos por UNION. O SQLite local aceita 500, então o erro só apareceria ao publicar. */
export function withinD1Limits(sql: string): string {
  if ((sql.match(/\b(UNION|INTERSECT|EXCEPT)\b/g) ?? []).length > 4) throw new Error('Consulta com mais de 5 SELECTs juntos: o D1 recusa. Use json_each para listas.');
  return sql;
}

function createSqlite(file: string): Db {
  // Carregado sob demanda: em produção (D1) o módulo nativo nunca é aberto.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Database = require('better-sqlite3') as typeof import('better-sqlite3');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const conn = new Database(file);
  conn.pragma('journal_mode = WAL');
  conn.pragma('foreign_keys = ON');
  // Só no banco local: imita a distância do banco de produção, para medir a velocidade das páginas.
  const delay = Number(process.env.DB_DELAY_MS) || 0;
  const far = async () => { if (delay) await new Promise((done) => setTimeout(done, delay)); };
  return {
    driver: 'sqlite',
    async all(sql, params = []) {
      await far();
      return conn.prepare(withinD1Limits(sql)).all(...params.map(normalize)) as any[];
    },
    async first(sql, params = []) {
      await far();
      return conn.prepare(withinD1Limits(sql)).get(...params.map(normalize)) as any;
    },
    async run(sql, params = []) {
      await far();
      const result = conn.prepare(withinD1Limits(sql)).run(...params.map(normalize));
      return { changes: result.changes };
    },
    async exec(sql) {
      conn.exec(sql);
    },
  };
}

/** Só leitura, e sem coluna de arquivo (`data`), pode dividir o pedido com outras. */
const isRead = (sql: string): boolean => /^\s*(SELECT|WITH)\b/i.test(sql) && !/\b(INSERT|UPDATE|DELETE|REPLACE\s+INTO)\b/i.test(sql);
export const canShare = (sql: string): boolean => isRead(sql) && !/\bdata\b/i.test(sql);

/** Pela API REST da Cloudflare. */
export const createD1 = (accountId: string, databaseId: string, token: string): Db =>
  remoteD1(`https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${databaseId}/query`, token);

/** Pelo Worker ligado direto ao banco. Endereço sem https ou chave curta não sobem. */
export function createWorkerD1(address: string, key: string): Db {
  if (!/^https:\/\//.test(address) && !/^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(address)) throw new Error('DB_WORKER_URL precisa começar com https://');
  if (key.length < 32) throw new Error('DB_WORKER_KEY precisa ter 32 letras ou mais.');
  return remoteD1(address, key, true);
}

/** `direct`: uma falha de rede repete a leitura uma vez. Gravação nunca se repete: ela pode ter entrado antes da falha. */
function remoteD1(url: string, token: string, direct = false): Db {
  let measured = false;

  async function send(body: unknown, again = false): Promise<any[]> {
    try {
      return await sendOnce(body);
    } catch (err) {
      const status = (err as { status?: number }).status ?? 500;
      if (!direct || !again || (status < 500 && status !== 429)) throw err;
      await new Promise((done) => setTimeout(done, 150));
      return sendOnce(body);
    }
  }
  async function sendOnce(body: unknown): Promise<any[]> {
    const start = Date.now();
    const res = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      ...(direct ? { signal: AbortSignal.timeout(20_000), redirect: 'error' as const } : {}),
    });
    const json: any = await res.json().catch(() => null);
    if (!res.ok || !json?.success) {
      throw Object.assign(new Error(`Falha no D1 (${res.status}): ${JSON.stringify(json?.errors ?? null)}`), { status: res.status });
    }
    if (!measured) {
      // Uma vez por instância: de onde o banco responde e quanto demora a ida e volta.
      measured = true;
      const meta = json.result?.[0]?.meta;
      console.info(`Banco${direct ? ' (direto)' : ''}: região ${meta?.served_by_region ?? '?'}, ${Date.now() - start} ms no total, ${meta?.duration ?? '?'} ms na consulta`);
    }
    return json.result ?? [];
  }

  const query = async (sql: string, params: Params = []): Promise<any> => (await send({ sql, params: params.map(normalize) }, isRead(sql)))[0] ?? {};

  /**
   * A API da Cloudflare aceita 1.200 pedidos a cada 5 minutos na conta inteira, e cada ida leva perto de 0,4 s.
   * Leituras pedidas no mesmo instante vão juntas em um pedido só. Gravação e arquivo grande continuam sozinhos.
   */
  type Read = { sql: string; params: Params; ok: (r: any) => void; fail: (e: unknown) => void };
  let waiting: Read[] = [];
  const alone = (r: Read) => query(r.sql, r.params).then(r.ok, r.fail);

  async function flush(): Promise<void> {
    const all = waiting;
    waiting = [];
    for (let i = 0; i < all.length; i += 20) void sendReads(all.slice(i, i + 20));
  }
  async function sendReads(reads: Read[]): Promise<void> {
    if (reads.length === 1) return alone(reads[0]);
    try {
      const results = await send({ batch: reads.map((r) => ({ sql: r.sql, params: r.params.map(normalize) })) }, true);
      if (results.length !== reads.length) throw Object.assign(new Error('Falha no D1: resposta incompleta'), { status: 400 });
      reads.forEach((r, i) => r.ok(results[i]));
    } catch (err) {
      // Uma consulta com erro derruba o grupo: cada uma vai sozinha e só a errada falha. Limite ou queda do banco não se repete.
      const status = (err as { status?: number }).status ?? 500;
      if (status < 500 && status !== 429) reads.forEach((r) => void alone(r));
      else reads.forEach((r) => r.fail(err));
    }
  }
  const read = (sql: string, params: Params = []): Promise<any> => {
    if (!canShare(sql)) return query(sql, params);
    return new Promise((ok, fail) => {
      if (!waiting.length) setImmediate(() => void flush());
      waiting.push({ sql, params, ok, fail });
    });
  };

  return {
    driver: 'd1',
    async all(sql, params = []) {
      const r = await read(sql, params);
      return r.results ?? [];
    },
    async first(sql, params = []) {
      const r = await read(sql, params);
      return (r.results ?? [])[0];
    },
    async run(sql, params = []) {
      const r = await query(sql, params);
      return { changes: r.meta?.changes ?? 0 };
    },
    async exec(sql) {
      const statements = sql
        .split(/;\s*\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      for (const statement of statements) await query(statement);
    },
  };
}

/** Abre, em toda leitura, as colunas cifradas pela Athenys (src/lib/vault.ts). */
function withVault(raw: Db): Db {
  return {
    ...raw,
    all: async <T>(sql: string, params?: Params) => (await raw.all<T>(sql, params)).map(unsealRow),
    first: async <T>(sql: string, params?: Params) => unsealRow(await raw.first<T>(sql, params)),
  };
}

let instance: Db | null = null;

export function db(): Db {
  if (instance) return instance;
  const workerUrl = process.env.DB_WORKER_URL?.trim();
  const workerKey = process.env.DB_WORKER_KEY?.trim();
  // Só um dos dois é erro de configuração: seguir pelo outro caminho poderia gravar em um banco diferente.
  if (!!workerUrl !== !!workerKey) throw new Error('Banco: defina DB_WORKER_URL e DB_WORKER_KEY juntos.');
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const databaseId = process.env.CLOUDFLARE_D1_DATABASE_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;

  if (workerUrl && workerKey) {
    instance = withVault(createWorkerD1(workerUrl, workerKey));
  } else if (accountId && databaseId && token) {
    instance = withVault(createD1(accountId, databaseId, token));
  } else if (process.env.NODE_ENV === 'production' && !process.env.DATABASE_PATH) {
    throw new Error(
      'Banco não configurado: defina DB_WORKER_URL e DB_WORKER_KEY (ou CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_D1_DATABASE_ID e CLOUDFLARE_API_TOKEN).',
    );
  } else {
    instance = withVault(createSqlite(process.env.DATABASE_PATH || path.join(process.cwd(), 'data', 'chacalpay.db')));
  }
  return instance;
}

/**
 * Ao publicar, com os dois caminhos configurados: a ligação direta tem de chegar ao mesmo banco da API.
 * Compara as contas mais antigas, que não mudam com venda nova. Se não bater, a versão nova não entra no ar.
 */
export async function checkSameDatabase(direct: Db, api: Db): Promise<number> {
  const sql = 'SELECT id, created_at FROM merchants ORDER BY created_at, id LIMIT 20';
  const start = Date.now();
  const a = await direct.all(sql);
  const took = Date.now() - start;
  const b = await api.all(sql);
  const key = (rows: any[]) => rows.map((r) => `${r.id}|${r.created_at}`).join(',');
  if (!b.length || key(a) !== key(b)) throw new Error('A ligação direta não chegou ao mesmo banco da API. Nada foi alterado.');
  return took;
}
export async function checkDirectPath(): Promise<void> {
  const e = process.env;
  if (!e.DB_WORKER_URL || !e.DB_WORKER_KEY || !e.CLOUDFLARE_ACCOUNT_ID || !e.CLOUDFLARE_D1_DATABASE_ID || !e.CLOUDFLARE_API_TOKEN) return;
  const took = await checkSameDatabase(createWorkerD1(e.DB_WORKER_URL.trim(), e.DB_WORKER_KEY.trim()), createD1(e.CLOUDFLARE_ACCOUNT_ID, e.CLOUDFLARE_D1_DATABASE_ID, e.CLOUDFLARE_API_TOKEN));
  console.log(`[migrate] Ligação direta confere com o banco da API (${took} ms na primeira ida).`);
}

/** Aplica db/schema.sql. Idempotente (usa CREATE ... IF NOT EXISTS). */
/**
 * Bancos criados antes dos novos tipos de documento têm uma restrição (CHECK) que não aceita
 * 'doc_frente', 'doc_verso' nem 'selfie_documento'. SQLite não altera restrições, então as tabelas são recriadas.
 * Ordem segura e retomável:
 *  1. copia arquivos e pedaços para tabelas auxiliares e confere as contagens (o original não é tocado);
 *  2. só então apaga as tabelas antigas e renomeia a nova de arquivos;
 *  3. restaura os pedaços a partir da cópia auxiliar e confere de novo antes de apagá-la.
 * Se a execução cair no meio, a próxima continua sem perder dados.
 */
const KYC_FILE_COLS = 'id, merchant_id, kind, filename, mime, size_bytes, sha256, chunks, status, review_note, uploaded_by, reviewed_by, reviewed_at, created_at';
async function count(sql: string): Promise<number> {
  return (await db().first<{ n: number }>(sql))?.n ?? 0;
}
async function tableExists(name: string): Promise<boolean> {
  return !!(await db().first(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`, [name]));
}
async function migrateKycKinds(): Promise<void> {
  const d = db();
  const old = await d.first<{ sql: string }>(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'kyc_files'`);
  if (old && !old.sql.includes("'selfie_documento'")) {
    // 1. cópias (o original continua intacto até aqui)
    await d.exec('DROP TABLE IF EXISTS kyc_files_new');
    await d.exec('DROP TABLE IF EXISTS kyc_chunks_tmp');
    await d.exec(`CREATE TABLE kyc_files_new (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  kind TEXT NOT NULL CHECK (kind IN ('identidade', 'selfie', 'cartao_cnpj', 'contrato_social', 'comprovante_endereco', 'doc_frente', 'doc_verso', 'selfie_documento')),
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  chunks INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  review_note TEXT,
  uploaded_by TEXT,
  reviewed_by TEXT,
  reviewed_at TEXT,
  created_at TEXT NOT NULL
)`);
    await d.exec(`INSERT INTO kyc_files_new (${KYC_FILE_COLS}) SELECT ${KYC_FILE_COLS} FROM kyc_files`);
    await d.exec(`CREATE TABLE kyc_chunks_tmp AS SELECT file_id, seq, data FROM kyc_chunks`);
    if ((await count('SELECT COUNT(*) AS n FROM kyc_files')) !== (await count('SELECT COUNT(*) AS n FROM kyc_files_new'))) {
      throw new Error('Migração de documentos interrompida: arquivos não conferem. Nada foi removido.');
    }
    if ((await count('SELECT COUNT(*) AS n FROM kyc_chunks')) !== (await count('SELECT COUNT(*) AS n FROM kyc_chunks_tmp'))) {
      throw new Error('Migração de documentos interrompida: pedaços não conferem. Nada foi removido.');
    }
    // 2. troca
    await d.exec('DROP TABLE kyc_chunks');
    await d.exec('DROP TABLE kyc_files');
    await d.exec('ALTER TABLE kyc_files_new RENAME TO kyc_files');
  }
  // 3. restaura os pedaços a partir da cópia auxiliar
  if (await tableExists('kyc_chunks_tmp')) {
    await d.exec(`CREATE TABLE IF NOT EXISTS kyc_chunks (
  file_id TEXT NOT NULL REFERENCES kyc_files(id),
  seq INTEGER NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (file_id, seq)
)`);
    await d.exec('INSERT OR IGNORE INTO kyc_chunks (file_id, seq, data) SELECT file_id, seq, data FROM kyc_chunks_tmp');
    if ((await count('SELECT COUNT(*) AS n FROM kyc_chunks')) < (await count('SELECT COUNT(*) AS n FROM kyc_chunks_tmp'))) {
      throw new Error('Migração de documentos interrompida: pedaços não restaurados. A cópia auxiliar foi mantida.');
    }
    await d.exec('DROP TABLE kyc_chunks_tmp');
  }
}

export async function migrate(): Promise<void> {
  await migrateKycKinds();
  const schema = fs.readFileSync(path.join(process.cwd(), 'db', 'schema.sql'), 'utf8');
  await db().exec(schema);
  await grantExistingRoutes();
}

/**
 * Contas que já existiam continuam com as rotas de Pix que usavam. Só roda uma vez; conta nova segue a regra do painel (Rotas).
 * Fica de fora a conta em que a equipe já escolheu as rotas à mão. Escolha vazia não conta: era um defeito da primeira tela de rotas.
 */
async function grantExistingRoutes(): Promise<void> {
  const d = db();
  if (await d.first(`SELECT value FROM settings WHERE key = 'pix_grants_v2'`)) return;
  const now = new Date().toISOString();
  const names = JSON.stringify(['efi', 'eleva', 'medusa', 'asaas', 'eleva2', 'eleva3', 'eleva4']);
  await d.run(
    `INSERT OR IGNORE INTO merchant_pix_grants (merchant_id, provider, created_at)
     SELECT m.id, r.name, ? FROM merchants m CROSS JOIN (SELECT value AS name FROM json_each(?)) r
      WHERE NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.merchant_id = m.id AND a.action = 'pix_route.grants_changed' AND a.details NOT LIKE '%"routes":[]%')
        ${(await tableExists('merchant_pix_routes_off')) ? 'AND NOT EXISTS (SELECT 1 FROM merchant_pix_routes_off o WHERE o.merchant_id = m.id AND o.provider = r.name)' : ''}`,
    [now, names],
  );
  await d.run(`INSERT OR IGNORE INTO settings (key, value) VALUES ('pix_grants_migrated', ?), ('pix_grants_v2', ?)`, [now, now]);
}
