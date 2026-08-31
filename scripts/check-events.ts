import pg from 'pg';
(async () => {
  const c = new pg.Client({connectionString: `postgres://postgres.juwcrmnhnukxkjkkggcn:${encodeURIComponent(process.env.SUPABASE_DB_PASSWORD!)}@aws-1-us-west-2.pooler.supabase.com:5432/postgres`});
  await c.connect();
  const r = await c.query(`select id, ship, type, is_bid, date from events order by id`);
  console.log(`events: ${r.rows.length}`);
  r.rows.forEach(x => console.log(' ', x));
  await c.end();
})();
