import pg from 'pg';
(async () => {
  const c = new pg.Client({connectionString: `postgres://postgres.juwcrmnhnukxkjkkggcn:${encodeURIComponent(process.env.SUPABASE_DB_PASSWORD!)}@aws-1-us-west-2.pooler.supabase.com:5432/postgres`});
  await c.connect();
  const r = await c.query(`select line, count(*) from posted_rows group by line order by line`);
  r.rows.forEach(x => console.log('  line', x.line, ':', x.count));
  await c.end();
})();
