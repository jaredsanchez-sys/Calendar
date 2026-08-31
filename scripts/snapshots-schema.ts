import pg from 'pg';
(async () => {
  const c = new pg.Client({connectionString: `postgres://postgres.juwcrmnhnukxkjkkggcn:${encodeURIComponent(process.env.SUPABASE_DB_PASSWORD!)}@aws-1-us-west-2.pooler.supabase.com:5432/postgres`});
  await c.connect();
  await c.query(`
    create table if not exists snapshots (
      id bigserial primary key,
      created_at timestamptz not null default now(),
      source text not null default 'auto',
      payload jsonb not null
    );
    create index if not exists snapshots_created_at_idx on snapshots(created_at desc);
    alter table snapshots enable row level security;
  `);
  // RLS: anyone with anon key can read snapshots (needed for the UI)
  try { await c.query(`create policy "snapshots open select" on snapshots for select using (true)`); } catch (e: any) { console.log('select policy:', e.message); }
  // Inserts/deletes are server-side only (cron route uses service role, bypasses RLS).
  console.log('snapshots table ready');
  await c.end();
})();
