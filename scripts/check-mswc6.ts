import pg from 'pg';
(async () => {
  const c = new pg.Client({connectionString: `postgres://postgres.juwcrmnhnukxkjkkggcn:${encodeURIComponent(process.env.SUPABASE_DB_PASSWORD!)}@aws-1-us-west-2.pooler.supabase.com:5432/postgres`});
  await c.connect();
  const r = await c.query(`select id, type, ship from events where id=1781295888258 or ship='MS-WC6'`);
  console.log('MS-WC6 search:', r.rows);
  await c.end();
})();
