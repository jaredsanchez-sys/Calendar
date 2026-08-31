import pg from 'pg';
(async () => {
  const c = new pg.Client({connectionString: `postgres://postgres.juwcrmnhnukxkjkkggcn:${encodeURIComponent(process.env.SUPABASE_DB_PASSWORD!)}@aws-1-us-west-2.pooler.supabase.com:5432/postgres`});
  await c.connect();
  const r = await c.query(`select id, created_at, source, jsonb_array_length(payload->'events') as n_events, jsonb_array_length(payload->'posted_rows') as n_posted from snapshots order by created_at desc limit 10`);
  r.rows.forEach(x => console.log(' ', x));
  await c.end();
})();
