import pg from 'pg';
(async () => {
  const c = new pg.Client({connectionString: `postgres://postgres.juwcrmnhnukxkjkkggcn:${encodeURIComponent(process.env.SUPABASE_DB_PASSWORD!)}@aws-1-us-west-2.pooler.supabase.com:5432/postgres`});
  await c.connect();
  const r = await c.query(`select id, ship, type, date, shipped, shipped_at from events where ship in ('MS-EC3','MS-EC4','MS-EC5','PW15','PW16','ABE8-1') order by date`);
  r.rows.forEach(x => console.log(x));
  await c.end();
})();
