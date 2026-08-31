import pg from 'pg';
(async () => {
  const c = new pg.Client({connectionString: `postgres://postgres.juwcrmnhnukxkjkkggcn:${encodeURIComponent(process.env.SUPABASE_DB_PASSWORD!)}@aws-1-us-west-2.pooler.supabase.com:5432/postgres`});
  await c.connect();
  const r = await c.query(`select id, type, date, ship, shipped, array_length(truck_arcs,1) as arcs from events where type in ('ob_sched','ob_tent','shipment') order by date`);
  console.log(`OUTBOUND-CATEGORY EVENTS: ${r.rows.length}`);
  r.rows.forEach(x => console.log(' ', x.type.padEnd(9), x.date.toISOString().slice(0,10), '|', x.ship?.padEnd(20), '| shipped:', x.shipped, '| arcs:', x.arcs));
  await c.end();
})();
