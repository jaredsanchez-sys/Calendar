// Additive merge of posted_rows from a backup file into Supabase.
// For each (line, id) in backup: if not present in DB, insert it. Existing rows untouched.
import pg from 'pg';
import fs from 'fs';
import path from 'path';

(async () => {
  const root = path.resolve(__dirname, '..');
  const backup = JSON.parse(fs.readFileSync(path.join(root, 'reference/merge-source.json'), 'utf8'));
  const posted = backup.posted as Record<string, Array<{id:string;ship:string;arc:string;hrs:number;done?:boolean}>>;
  const c = new pg.Client({connectionString: `postgres://postgres.juwcrmnhnukxkjkkggcn:${encodeURIComponent(process.env.SUPABASE_DB_PASSWORD!)}@aws-1-us-west-2.pooler.supabase.com:5432/postgres`});
  await c.connect();
  const existing = await c.query(`select id from posted_rows`);
  const existingIds = new Set(existing.rows.map((r: any) => String(r.id)));
  console.log(`DB currently has ${existingIds.size} posted rows`);
  let added = 0; let skipped = 0;
  for (const lineKey of ['1','2','3'] as const) {
    const rows = posted[lineKey] || [];
    const line = Number(lineKey);
    for (let i=0;i<rows.length;i++){
      const r = rows[i];
      if(existingIds.has(String(r.id))){ skipped++; continue; }
      await c.query(
        `insert into posted_rows (id, line, ship, arc, hrs, done, sort_order) values ($1,$2,$3,$4,$5,$6,$7)`,
        [String(r.id), line, r.ship, r.arc, Number(r.hrs ?? 0), !!r.done, i]
      );
      added++;
      console.log(`  + L${line} ${r.ship} ${r.arc} ${r.hrs}h`);
    }
  }
  console.log(`Done. Added ${added}, skipped (already present) ${skipped}.`);
  // Bump app_state to trigger realtime fanout
  await c.query(`update app_state set data_updated_at = now() where id = 1`);
  await c.end();
})();
