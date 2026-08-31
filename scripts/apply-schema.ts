// One-off schema applier. Reads .env.local and supabase/schema.sql,
// executes the entire SQL against the Supabase Postgres via the session pooler.
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

const root = path.resolve(__dirname, '..');
const env = Object.fromEntries(
  fs.readFileSync(path.join(root, '.env.local'), 'utf8')
    .split('\n').filter(Boolean).map(l => {
      const i = l.indexOf('=');
      return [l.slice(0, i), l.slice(i + 1)];
    })
);

const url = env.NEXT_PUBLIC_SUPABASE_URL;
const pw  = env.SUPABASE_DB_PASSWORD;
const projectRef = new URL(url).hostname.split('.')[0];

// Try multiple connection strategies — direct first, then pooler variants
const candidates = [
  `postgres://postgres:${encodeURIComponent(pw)}@db.${projectRef}.supabase.co:5432/postgres`,
  `postgres://postgres.${projectRef}:${encodeURIComponent(pw)}@aws-1-us-west-2.pooler.supabase.com:5432/postgres`,
  `postgres://postgres.${projectRef}:${encodeURIComponent(pw)}@aws-0-us-west-2.pooler.supabase.com:5432/postgres`,
  `postgres://postgres.${projectRef}:${encodeURIComponent(pw)}@aws-1-us-east-1.pooler.supabase.com:5432/postgres`,
];
let connStr = candidates[0];

const sql = fs.readFileSync(path.join(root, 'supabase', 'schema.sql'), 'utf8');

(async () => {
  // Try candidates until one connects
  let client: pg.Client | null = null;
  for (const c of candidates) {
    const host = new URL(c).hostname;
    try {
      const t = new pg.Client({ connectionString: c, connectionTimeoutMillis: 5000 });
      await t.connect();
      client = t;
      connStr = c;
      console.log(`connected via ${host}`);
      break;
    } catch (e: any) {
      console.log(`  ${host}: ${e.message.split('\n')[0]}`);
    }
  }
  if (!client) throw new Error('no pg endpoint reachable');
  console.log(`applying ${sql.length} bytes of SQL...`);
  try {
    await client.query(sql);
    console.log('schema applied.');
  } catch (e: any) {
    console.error('SQL error:', e.message);
    throw e;
  } finally {
    await client.end();
  }
  // sanity check: list tables (reuse same successful connStr)
  const c2 = new pg.Client({ connectionString: connStr });
  await c2.connect();
  const r = await c2.query(`select tablename from pg_tables where schemaname='public' order by tablename`);
  console.log('public tables:', r.rows.map(x => x.tablename).join(', '));
  await c2.end();
})();
