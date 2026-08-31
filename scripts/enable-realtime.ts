import pg from 'pg';
(async () => {
  const c = new pg.Client({connectionString: `postgres://postgres.juwcrmnhnukxkjkkggcn:${encodeURIComponent(process.env.SUPABASE_DB_PASSWORD!)}@aws-1-us-west-2.pooler.supabase.com:5432/postgres`});
  await c.connect();
  // Add tables to the realtime publication
  for (const t of ['events','manual_inbound','posted_rows','arc_pallets','completed_arcs','app_state']) {
    try {
      await c.query(`alter publication supabase_realtime add table ${t}`);
      console.log(`+ ${t}: added to realtime publication`);
    } catch (e: any) {
      console.log(`  ${t}: ${e.message}`);
    }
  }
  await c.end();
})();
