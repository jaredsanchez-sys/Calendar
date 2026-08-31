import pg from 'pg';
(async () => {
  const c = new pg.Client({connectionString: `postgres://postgres.juwcrmnhnukxkjkkggcn:${encodeURIComponent(process.env.SUPABASE_DB_PASSWORD!)}@aws-1-us-west-2.pooler.supabase.com:5432/postgres`});
  await c.connect();
  for (const t of ['events','manual_inbound','posted_rows','arc_pallets','completed_arcs']) {
    const r = await c.query(`select count(*) from ${t}`);
    console.log(t.padEnd(16), r.rows[0].count);
  }
  const r2 = await c.query(`select data_updated_at from app_state where id=1`);
  console.log('data_updated_at:', r2.rows[0].data_updated_at);
  const r3 = await c.query(`select type, count(*) from events group by type order by type`);
  console.log('\nevent types:'); r3.rows.forEach(x => console.log(' ', x.type, x.count));
  await c.end();
})();
