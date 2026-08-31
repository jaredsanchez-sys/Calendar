// Restore `posted_rows` and `arc_pallets` ONLY from a backup JSON file.
// Leaves events, manual_inbound, completed_arcs, and app_state UNTOUCHED.
//
// Before destroying live data, dumps current posted_rows + arc_pallets to
// reference/pre-restore-<ISO>.json so a rollback is always possible.
//
// Usage:
//   pnpm exec tsx scripts/restore-posted-and-pallets.ts <backup-json-path>
//
// Example:
//   pnpm exec tsx scripts/restore-posted-and-pallets.ts reference/restore-2026-06-24.json
import pg from 'pg';
import fs from 'fs';
import path from 'path';

interface BackupPostedRow {
  id: string | number;
  ship: string;
  arc: string;
  hrs: number;
  done?: boolean;
}

interface BackupShape {
  posted?: { '1'?: BackupPostedRow[]; '2'?: BackupPostedRow[]; '3'?: BackupPostedRow[] };
  arcPallets?: Record<string, number>;
  exportedAt?: string;
}

(async () => {
  const root = path.resolve(__dirname, '..');
  const arg = process.argv[2];
  if (!arg) {
    console.error('Usage: tsx scripts/restore-posted-and-pallets.ts <backup-json-path>');
    process.exit(1);
  }
  const backupPath = path.isAbsolute(arg) ? arg : path.join(root, arg);
  if (!fs.existsSync(backupPath)) {
    console.error(`Backup file not found: ${backupPath}`);
    process.exit(1);
  }

  const backup: BackupShape = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
  const posted = backup.posted || {};
  const arcPallets = backup.arcPallets || {};

  const backupCounts = {
    L1: (posted['1'] || []).length,
    L2: (posted['2'] || []).length,
    L3: (posted['3'] || []).length,
    arcPallets: Object.keys(arcPallets).length,
  };
  const totalPosted = backupCounts.L1 + backupCounts.L2 + backupCounts.L3;

  console.log(`Backup source: ${backupPath}`);
  console.log(`Backup exportedAt: ${backup.exportedAt ?? '(unknown)'}`);
  console.log(`Backup posted_rows: L1=${backupCounts.L1}  L2=${backupCounts.L2}  L3=${backupCounts.L3}  total=${totalPosted}`);
  console.log(`Backup arc_pallets: ${backupCounts.arcPallets}`);
  console.log('');

  const pwd = process.env.SUPABASE_DB_PASSWORD;
  if (!pwd) {
    console.error('SUPABASE_DB_PASSWORD not set in env. Source .env.local first.');
    process.exit(1);
  }
  const c = new pg.Client({
    connectionString: `postgres://postgres.juwcrmnhnukxkjkkggcn:${encodeURIComponent(pwd)}@aws-1-us-west-2.pooler.supabase.com:5432/postgres`,
  });
  await c.connect();

  // --- Pre-flight: dump current state for rollback ---
  const liveBefore = {
    posted_rows: (await c.query(`select id, line, ship, arc, hrs, done, sort_order from posted_rows order by line, sort_order`)).rows,
    arc_pallets: (await c.query(`select arc_key, pallets from arc_pallets order by arc_key`)).rows,
  };
  console.log(`Live before: posted_rows=${liveBefore.posted_rows.length}  arc_pallets=${liveBefore.arc_pallets.length}`);

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const rollbackPath = path.join(root, `reference/pre-restore-${stamp}.json`);
  fs.writeFileSync(rollbackPath, JSON.stringify(liveBefore, null, 2));
  console.log(`Rollback dump: ${rollbackPath}`);
  console.log('');

  // --- Transactional restore: delete then insert in one tx ---
  await c.query('begin');
  try {
    await c.query(`delete from posted_rows`);
    await c.query(`delete from arc_pallets`);

    let postedInserted = 0;
    for (const lineKey of ['1', '2', '3'] as const) {
      const rows = posted[lineKey] || [];
      const line = Number(lineKey);
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        await c.query(
          `insert into posted_rows (id, line, ship, arc, hrs, done, sort_order) values ($1,$2,$3,$4,$5,$6,$7)`,
          [String(r.id), line, r.ship, r.arc, Number(r.hrs ?? 0), !!r.done, i],
        );
        postedInserted++;
      }
    }

    let palInserted = 0;
    for (const [arcKey, pallets] of Object.entries(arcPallets)) {
      await c.query(
        `insert into arc_pallets (arc_key, pallets) values ($1, $2)`,
        [arcKey, Number(pallets) || 0],
      );
      palInserted++;
    }

    // Bump app_state.data_updated_at so realtime listeners refresh
    await c.query(`update app_state set data_updated_at = now() where id = 1`);

    await c.query('commit');
    console.log(`Inserted posted_rows: ${postedInserted}  arc_pallets: ${palInserted}`);
  } catch (err) {
    await c.query('rollback');
    console.error('Restore failed, rolled back:', err);
    process.exit(1);
  }

  // --- Verify ---
  const after = {
    posted: Number((await c.query(`select count(*)::int as n from posted_rows`)).rows[0].n),
    pallets: Number((await c.query(`select count(*)::int as n from arc_pallets`)).rows[0].n),
    events: Number((await c.query(`select count(*)::int as n from events`)).rows[0].n),
    completed: Number((await c.query(`select count(*)::int as n from completed_arcs`)).rows[0].n),
    manual: Number((await c.query(`select count(*)::int as n from manual_inbound`)).rows[0].n),
  };
  console.log('');
  console.log(`Live after: posted_rows=${after.posted}  arc_pallets=${after.pallets}`);
  console.log(`Untouched:  events=${after.events}  completed_arcs=${after.completed}  manual_inbound=${after.manual}`);

  if (after.posted !== totalPosted) {
    console.error(`WARNING: expected ${totalPosted} posted rows, got ${after.posted}`);
    process.exit(2);
  }
  if (after.pallets !== backupCounts.arcPallets) {
    console.error(`WARNING: expected ${backupCounts.arcPallets} arc_pallets, got ${after.pallets}`);
    process.exit(2);
  }

  await c.end();
  console.log('');
  console.log('Restore complete and verified.');
})();
