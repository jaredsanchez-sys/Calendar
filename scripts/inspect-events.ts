import pg from 'pg';
(async () => {
  const c = new pg.Client({connectionString: `postgres://postgres.juwcrmnhnukxkjkkggcn:${encodeURIComponent(process.env.SUPABASE_DB_PASSWORD!)}@aws-1-us-west-2.pooler.supabase.com:5432/postgres`});
  await c.connect();
  const r = await c.query(`select type, count(*) from events group by type order by type`);
  console.log('current events by type:'); r.rows.forEach(x => console.log(' ', x.type, x.count));
  const r2 = await c.query(`select id, type, date, ship, bol, notes from events where type='ob_tent' order by date`);
  console.log('\nob_tent rows in DB:', r2.rows.length); r2.rows.forEach(x => console.log(' ', x));
  await c.end();
})();
