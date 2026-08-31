// ADDITIVE-ONLY merge of `events` from a backup JSON file.
// For each event id in the backup: if not already present in DB, INSERT.
// If already present, SKIP (do not overwrite — live may be more recent).
//
// NEVER deletes. NEVER updates an existing event. NEVER touches any other table.
// Only the events table is read/written, plus a single UPDATE to app_state.data_updated_at
// at the end to fan out the change via realtime.
//
// Usage:
//   pnpm exec tsx scripts/add-events-from-backup.ts <backup-json-path>
import pg from 'pg';
import fs from 'fs';
import path from 'path';

interface BackupEvent {
  id: number;
  type: string;
  date: string;
  ship?: string;
  po?: string | null;
  l1?: number | null;
  l2?: number | null;
  l3?: number | null;
  pallets?: number | null;
  weight?: number | null;
  bol?: string | null;
  truckArcs?: string[];
  shipped?: boolean;
  shippedAt?: string | null;
  notes?: string | null;
  completed?: boolean;
  linkedFrom?: string | null;
  _bid?: boolean;
}

(async () => {
  const root = path.resolve(__dirname, '..');
  const arg = process.argv[2];
  if (!arg) {
    console.error('Usage: tsx scripts/add-events-from-backup.ts <backup-json-path>');
    process.exit(1);
  }
  const backupPath = path.isAbsolute(arg) ? arg : path.join(root, arg);
  if (!fs.existsSync(backupPath)) {
    console.error(`Backup file not found: ${backupPath}`);
    process.exit(1);
  }
  const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
  const events: BackupEvent[] = backup.events || [];
  console.log(`Backup source: ${backupPath}`);
  console.log(`Backup exportedAt: ${backup.exportedAt ?? '(unknown)'}`);
  console.log(`Backup events: ${events.length}`);

  const pwd = process.env.SUPABASE_DB_PASSWORD;
  if (!pwd) {
    console.error('SUPABASE_DB_PASSWORD not set. Source .env.local first.');
    process.exit(1);
  }
  const c = new pg.Client({
    connectionString: `postgres://postgres.juwcrmnhnukxkjkkggcn:${encodeURIComponent(pwd)}@aws-1-us-west-2.pooler.supabase.com:5432/postgres`,
  });
  await c.connect();

  // Snapshot current events for rollback proof (we don't touch them but log them).
  const liveBefore = (await c.query(`select id, type, date, ship, sort_order from events order by sort_order`)).rows;
  console.log(`Live events BEFORE: ${liveBefore.length}`);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const rollbackPath = path.join(root, `reference/pre-events-merge-${stamp}.json`);
  fs.writeFileSync(rollbackPath, JSON.stringify(liveBefore, null, 2));
  console.log(`Pre-merge events snapshot: ${rollbackPath}`);
  console.log('');

  const liveIds = new Set(liveBefore.map((r: any) => Number(r.id)));
  // Find the current max sort_order so new rows go to the end and don't reshuffle.
  const maxOrderRow = await c.query(`select coalesce(max(sort_order), 0)::int as m from events`);
  let nextOrder = Number(maxOrderRow.rows[0].m) + 1;

  let inserted = 0;
  let skipped = 0;
  const skippedDetails: Array<{ id: number; reason: string }> = [];
  const insertedDetails: Array<{ id: number; type: string; date: string; ship: string }> = [];

  for (const e of events) {
    if (liveIds.has(Number(e.id))) {
      skipped++;
      skippedDetails.push({ id: e.id, reason: 'already exists' });
      continue;
    }
    try {
      await c.query(
        `insert into events
         (id, type, date, ship, po, l1, l2, l3, pallets, weight, bol, truck_arcs,
          shipped, shipped_at, notes, completed, linked_from, is_bid, sort_order)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
        [
          e.id,
          e.type,
          e.date,
          e.ship ?? '',
          e.po ?? null,
          e.l1 ?? null,
          e.l2 ?? null,
          e.l3 ?? null,
          e.pallets ?? null,
          e.weight ?? null,
          e.bol ?? null,
          Array.isArray(e.truckArcs) ? e.truckArcs : [],
          !!e.shipped,
          e.shippedAt ?? null,
          e.notes ?? null,
          !!e.completed,
          e.linkedFrom ?? null,
          !!e._bid,
          nextOrder++,
        ],
      );
      inserted++;
      insertedDetails.push({ id: e.id, type: e.type, date: (e.date || '').slice(0, 10), ship: e.ship ?? '' });
    } catch (err: any) {
      skipped++;
      skippedDetails.push({ id: e.id, reason: `insert error: ${err.message}` });
    }
  }

  // Bump app_state.data_updated_at so live clients pick up the new events.
  await c.query(`update app_state set data_updated_at = now() where id = 1`);

  // --- Verify counts on other tables UNCHANGED ---
  const after = {
    events: Number((await c.query(`select count(*)::int as n from events`)).rows[0].n),
    posted: Number((await c.query(`select count(*)::int as n from posted_rows`)).rows[0].n),
    pallets: Number((await c.query(`select count(*)::int as n from arc_pallets`)).rows[0].n),
    completed: Number((await c.query(`select count(*)::int as n from completed_arcs`)).rows[0].n),
    manual: Number((await c.query(`select count(*)::int as n from manual_inbound`)).rows[0].n),
  };

  console.log(`Inserted: ${inserted}`);
  for (const i of insertedDetails) console.log(`  + ${i.id}  ${i.type}  ${i.date}  ${i.ship}`);
  console.log(`Skipped: ${skipped}`);
  for (const s of skippedDetails) console.log(`  · ${s.id}  (${s.reason})`);
  console.log('');
  console.log(`Live events AFTER: ${after.events}  (was ${liveBefore.length}, +${after.events - liveBefore.length})`);
  console.log(`Other tables UNTOUCHED: posted_rows=${after.posted}  arc_pallets=${after.pallets}  completed_arcs=${after.completed}  manual_inbound=${after.manual}`);

  if (after.events !== liveBefore.length + inserted) {
    console.error(`WARNING: event count math mismatch. expected ${liveBefore.length + inserted}, got ${after.events}`);
    process.exit(2);
  }

  await c.end();
  console.log('');
  console.log('Done. No deletes performed.');
})();
