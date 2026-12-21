import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';

// Runs the real migration chain (schema.sql, which defines bump_data_updated_at() and app_state
// that 04_line_hours.sql's own trigger depends on, then 04 through 13 in order — 12 is reserved
// for tpl_inbound on another branch, so it's skipped here too) against an in-memory Postgres via
// pglite. This is the only way to prove supabase/13_lh_archive.sql's `before delete` trigger and
// its ARE regexes (\y/\m/\M, not \b) behave the way real Postgres behaves, not just how we think
// it does. No global/system Postgres install — pglite is a devDependency only.
const MIGRATIONS = [
  'schema.sql',
  '04_line_hours.sql',
  '05_line_hours_blackouts.sql',
  '06_line_hours_blackouts_receiving.sql',
  '07_line_hours_blackouts_teams.sql',
  '08_po_status.sql',
  '09_hold_until.sql',
  '10_drop_legacy_bid_marker.sql',
  '11_lh_floor_order.sql',
  '13_lh_archive.sql',
];

let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  for (const file of MIGRATIONS) {
    const sql = readFileSync(join(__dirname, '..', 'supabase', file), 'utf8');
    await db.exec(sql);
  }
}, 30000);

afterAll(async () => {
  await db.close();
});

async function insertItem(overrides: Record<string, unknown> = {}) {
  const row = {
    id: 'it-trigger-1',
    name: 'Pearl (Illy 923)',
    type: 'PO',
    l1: 3,
    l2: 0,
    l3: 0,
    l4: 0,
    note: 'ready to go',
    ...overrides,
  };
  await db.query(
    `insert into line_hours_items (id, name, type, l1, l2, l3, l4, note) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [row.id, row.name, row.type, row.l1, row.l2, row.l3, row.l4, row.note]
  );
  return row;
}

describe('13_lh_archive.sql trigger, against real Postgres (pglite)', () => {
  it('copies the full row into line_hours_archive on delete, and the delete actually proceeds', async () => {
    const row = await insertItem();

    const del = await db.query(`delete from line_hours_items where id = $1`, [row.id]);
    expect(del.affectedRows).toBe(1);

    const remaining = await db.query(`select 1 from line_hours_items where id = $1`, [row.id]);
    expect(remaining.rows).toHaveLength(0);

    const archived = await db.query<{
      item_id: string;
      name: string;
      note: string;
      l1: string;
      row_json: Record<string, unknown>;
      pos: string[];
    }>(`select item_id, name, note, l1, row_json, pos from line_hours_archive where item_id = $1`, [row.id]);
    expect(archived.rows).toHaveLength(1);
    const archive = archived.rows[0];
    expect(archive.item_id).toBe(row.id);
    expect(archive.name).toBe(row.name);
    expect(archive.note).toBe(row.note);
    expect(Number(archive.l1)).toBe(row.l1);
    expect(archive.row_json).toMatchObject({ id: row.id, name: row.name, note: row.note });
    expect(archive.pos).toEqual(['923']);
  });

  it('parses "Scrape 12.21" (a 2-digit token, not a PO) to no POs', async () => {
    const row = await insertItem({ id: 'it-trigger-2', name: 'Scrape 12.21', type: 'Scrape', note: null });
    await db.query(`delete from line_hours_items where id = $1`, [row.id]);
    const archived = await db.query<{ pos: string[] }>(
      `select pos from line_hours_archive where item_id = $1`,
      [row.id]
    );
    expect(archived.rows[0].pos).toEqual([]);
  });

  it('parses a "POs 941, 942" mention into both numbers', async () => {
    const row = await insertItem({ id: 'it-trigger-3', name: 'Mystery shipment', note: 'POs 941, 942' });
    await db.query(`delete from line_hours_items where id = $1`, [row.id]);
    const archived = await db.query<{ pos: string[] }>(
      `select pos from line_hours_archive where item_id = $1`,
      [row.id]
    );
    expect(new Set(archived.rows[0].pos)).toEqual(new Set(['941', '942']));
  });

  it('carries updated_by into cleared_by', async () => {
    await db.query(
      `insert into line_hours_items (id, name, type, l1, updated_by) values ($1,$2,$3,$4,$5)`,
      ['it-trigger-4', 'Krabby Patty', 'Current', 1, 'Jared']
    );
    await db.query(`delete from line_hours_items where id = $1`, ['it-trigger-4']);
    const archived = await db.query<{ cleared_by: string }>(
      `select cleared_by from line_hours_archive where item_id = $1`,
      ['it-trigger-4']
    );
    expect(archived.rows[0].cleared_by).toBe('Jared');
  });
});
