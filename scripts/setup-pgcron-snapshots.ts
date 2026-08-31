import pg from 'pg';
(async () => {
  const c = new pg.Client({connectionString: `postgres://postgres.juwcrmnhnukxkjkkggcn:${encodeURIComponent(process.env.SUPABASE_DB_PASSWORD!)}@aws-1-us-west-2.pooler.supabase.com:5432/postgres`});
  await c.connect();

  await c.query(`create extension if not exists pg_cron with schema extensions`);
  console.log('pg_cron extension ready');

  await c.query(`
    create or replace function take_snapshot() returns void as $fn$
    declare
      total int;
    begin
      -- dedupe: skip if a snapshot was taken in the last 5 minutes
      if exists (select 1 from snapshots where created_at > now() - interval '5 minutes') then
        return;
      end if;

      -- mass check: if everything is empty AND there are prior non-empty snapshots, skip
      select
        (select count(*) from events) +
        (select count(*) from posted_rows) +
        (select count(*) from completed_arcs) +
        (select count(*) from arc_pallets) +
        (select count(*) from manual_inbound)
      into total;
      if total = 0 and exists (select 1 from snapshots) then
        return;
      end if;

      insert into snapshots (source, payload)
      values (
        'cron',
        jsonb_build_object(
          'capturedAt', now()::text,
          'events', coalesce((select jsonb_agg(to_jsonb(events)) from events), '[]'::jsonb),
          'manual_inbound', coalesce((select jsonb_agg(to_jsonb(manual_inbound)) from manual_inbound), '[]'::jsonb),
          'posted_rows', coalesce((select jsonb_agg(to_jsonb(posted_rows)) from posted_rows), '[]'::jsonb),
          'arc_pallets', coalesce((select jsonb_agg(to_jsonb(arc_pallets)) from arc_pallets), '[]'::jsonb),
          'completed_arcs', coalesce((select jsonb_agg(to_jsonb(completed_arcs)) from completed_arcs), '[]'::jsonb),
          'app_state', (select to_jsonb(app_state) from app_state where id=1)
        )
      );

      -- prune snapshots older than 7 days
      delete from snapshots where created_at < now() - interval '7 days';
    end;
    $fn$ language plpgsql security definer;
  `);
  console.log('take_snapshot() function ready');

  // Schedule it every 30 minutes
  try {
    await c.query(`select cron.unschedule('arc-ops-snapshot')`);
  } catch (_) { /* doesn't exist yet */ }
  const r = await c.query(`select cron.schedule('arc-ops-snapshot', '*/30 * * * *', 'select take_snapshot()')`);
  console.log('cron scheduled, jobid:', r.rows[0]);

  // Fire it once now to seed the first snapshot
  await c.query(`select take_snapshot()`);
  const cnt = await c.query(`select count(*) from snapshots`);
  console.log('snapshots in table now:', cnt.rows[0].count);

  await c.end();
})();
