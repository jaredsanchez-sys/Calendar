import pg from 'pg';
(async () => {
  const c = new pg.Client({connectionString: `postgres://postgres.juwcrmnhnukxkjkkggcn:${encodeURIComponent(process.env.SUPABASE_DB_PASSWORD!)}@aws-1-us-west-2.pooler.supabase.com:5432/postgres`});
  await c.connect();
  const r = await c.query(`select id, ship, type, date from events where ship='PW16' or ship='PW15' or ship='MS-WC6'`);
  console.log(r.rows);
  await c.end();
})();
