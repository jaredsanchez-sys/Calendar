// Merge events from a backup file into Supabase.
// - id exists in DB → UPDATE to match backup
// - id missing      → INSERT
// Skip auto bid markers (sentinel id -1 or _bid:true).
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
  const backup = JSON.parse(fs.readFileSync(path.join(root, 'reference/merge-events-source.json'), 'utf8'));
  const events: BackupEvent[] = backup.events || [];
  const c = new pg.Client({connectionString: `postgres://postgres.juwcrmnhnukxkjkkggcn:${encodeURIComponent(process.env.SUPABASE_DB_PASSWORD!)}@aws-1-us-west-2.pooler.supabase.com:5432/postgres`});
  await c.connect();
  const existing = await c.query(`select id from events`);
  const existingIds = new Set(existing.rows.map((r: any) => String(r.id)));
  console.log(`DB currently has ${existingIds.size} events.`);
  let added = 0, updated = 0, skipped = 0;
  for (let i=0;i<events.length;i++){
    const e = events[i];
    if (e._bid) { skipped++; continue; } // never import auto bid markers
    const row = {
      id: e.id,
      type: e.type,
      date: e.date,
      ship: e.ship ?? '',
      po: e.po ?? null,
      l1: e.l1 ?? null,
      l2: e.l2 ?? null,
      l3: e.l3 ?? null,
      pallets: e.pallets ?? null,
      weight: e.weight ?? null,
      bol: e.bol ?? null,
      truck_arcs: Array.isArray(e.truckArcs) ? e.truckArcs : [],
      shipped: !!e.shipped,
      shipped_at: e.shippedAt ?? null,
      notes: e.notes ?? null,
      completed: !!e.completed,
      linked_from: e.linkedFrom ?? null,
      is_bid: false,
      sort_order: i,
    };
    const isUpdate = existingIds.has(String(e.id));
    if (isUpdate) {
      await c.query(
        `update events set type=$2, date=$3, ship=$4, po=$5, l1=$6, l2=$7, l3=$8, pallets=$9, weight=$10, bol=$11, truck_arcs=$12, shipped=$13, shipped_at=$14, notes=$15, completed=$16, linked_from=$17, is_bid=$18, sort_order=$19 where id=$1`,
        [row.id,row.type,row.date,row.ship,row.po,row.l1,row.l2,row.l3,row.pallets,row.weight,row.bol,row.truck_arcs,row.shipped,row.shipped_at,row.notes,row.completed,row.linked_from,row.is_bid,row.sort_order]
      );
      updated++;
      console.log(`  ~ ${row.type.padEnd(9)} ${row.date} ${row.ship}`);
    } else {
      await c.query(
        `insert into events (id,type,date,ship,po,l1,l2,l3,pallets,weight,bol,truck_arcs,shipped,shipped_at,notes,completed,linked_from,is_bid,sort_order) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
        [row.id,row.type,row.date,row.ship,row.po,row.l1,row.l2,row.l3,row.pallets,row.weight,row.bol,row.truck_arcs,row.shipped,row.shipped_at,row.notes,row.completed,row.linked_from,row.is_bid,row.sort_order]
      );
      added++;
      console.log(`  + ${row.type.padEnd(9)} ${row.date} ${row.ship}`);
    }
  }
  console.log(`Done. Added ${added}, updated ${updated}, skipped (bid markers) ${skipped}.`);
  await c.query(`update app_state set data_updated_at = now() where id = 1`);
  await c.end();
})();
