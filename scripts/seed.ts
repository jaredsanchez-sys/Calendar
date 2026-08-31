/**
 * Seed Supabase from reference/seed-data.json.
 *
 * Requires .env.local with:
 *   NEXT_PUBLIC_SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY  (service role — bypasses RLS for clean truncate)
 *
 * Run: npx tsx scripts/seed.ts
 */

import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

function loadEnv() {
  const file = path.join(process.cwd(), '.env.local');
  if (!fs.existsSync(file)) return;
  fs.readFileSync(file, 'utf8')
    .split('\n')
    .forEach((line) => {
      const m = line.match(/^([A-Z0-9_]+)\s*=\s*(.*?)\s*(#.*)?$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
    });
}

loadEnv();

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!URL || !SERVICE_KEY) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local');
  process.exit(1);
}

const sb = createClient(URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const arcKey = (ship: string, arc: string): string =>
  `${(ship || '').trim()}|${(arc || '').trim()}`;

async function main() {
  const seedPath = path.join(process.cwd(), 'reference', 'seed-data.json');
  const seed = JSON.parse(fs.readFileSync(seedPath, 'utf8'));

  const events = Array.isArray(seed.events) ? seed.events : [];
  const manual = Array.isArray(seed.manualInbound) ? seed.manualInbound : [];
  const posted = seed.posted || { 1: [], 2: [], 3: [] };
  const completed = Array.isArray(seed.completed) ? seed.completed : [];

  console.log('Truncating tables…');
  await sb.from('events').delete().neq('id', -1);
  await sb.from('manual_inbound').delete().neq('id', -1);
  await sb.from('posted_rows').delete().neq('id', '__never__');
  await sb.from('arc_pallets').delete().neq('arc_key', '__never__');
  await sb.from('completed_arcs').delete().neq('arc_k', '__never__');

  // events
  const eventRows = events.map((e: any, i: number) => ({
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
    is_bid: !!e._bid,
    sort_order: i,
  }));
  if (eventRows.length) {
    const { error } = await sb.from('events').insert(eventRows);
    if (error) throw error;
  }

  // manual_inbound
  const manualRows = manual.map((m: any, i: number) => ({
    id: m.id,
    ship: m.ship ?? '',
    po: m.po ?? '',
    l1: m.l1 ?? 0,
    l2: m.l2 ?? 0,
    l3: m.l3 ?? 0,
    pallets: m.pallets ?? null,
    weight: m.weight ?? null,
    completed: !!m.completed,
    sort_order: i,
  }));
  if (manualRows.length) {
    const { error } = await sb.from('manual_inbound').insert(manualRows);
    if (error) throw error;
  }

  // posted_rows: flatten {1:[],2:[],3:[]} → rows with `line` column
  const postedRows: any[] = [];
  ([1, 2, 3] as const).forEach((line) => {
    (posted[line] || posted[String(line)] || []).forEach((r: any, i: number) => {
      postedRows.push({
        id: String(r.id),
        line,
        ship: r.ship,
        arc: r.arc,
        hrs: Number(r.hrs ?? 0),
        done: !!r.done,
        sort_order: i,
      });
    });
  });
  if (postedRows.length) {
    const { error } = await sb.from('posted_rows').insert(postedRows);
    if (error) throw error;
  }

  // arc_pallets: harvest from posted rows that still carry .pallets (legacy seed format).
  const arcPallets: Record<string, number> = {};
  ([1, 2, 3] as const).forEach((line) => {
    (posted[line] || posted[String(line)] || []).forEach((r: any) => {
      const k = arcKey(r.ship, r.arc);
      if (arcPallets[k] == null && r.pallets != null) arcPallets[k] = Number(r.pallets);
    });
  });
  const arcPalRows = Object.entries(arcPallets).map(([k, v]) => ({ arc_key: k, pallets: v }));
  if (arcPalRows.length) {
    const { error } = await sb.from('arc_pallets').insert(arcPalRows);
    if (error) throw error;
  }

  // completed_arcs — seed may use the legacy single-row format (id/line/hrs at top level);
  // synthesize a 1-element rows_snapshot so the prototype's undo path still works.
  const completedRows = completed.map((c: any, i: number) => {
    const synthRow =
      c.line != null && c.id != null
        ? [{ line: c.line, id: String(c.id), ship: c.ship, arc: c.arc, hrs: Number(c.hrs ?? 0) }]
        : Array.isArray(c.rows)
          ? c.rows
          : null;
    return {
      ship: c.ship,
      arc: c.arc,
      arc_k: c.arcK || arcKey(c.ship, c.arc),
      completed_at: c.completedAt ?? null,
      shipped: !!c.shipped,
      shipped_at: c.shippedAt ?? null,
      rows_snapshot: synthRow,
      sort_order: i,
    };
  });
  if (completedRows.length) {
    const { error } = await sb.from('completed_arcs').insert(completedRows);
    if (error) throw error;
  }

  // app_state: reset queue counters; data_updated_at refreshes via trigger.
  const { error: appErr } = await sb
    .from('app_state')
    .update({
      queue_count: 0,
      queue_updated: null,
      data_updated_at: new Date().toISOString(),
    })
    .eq('id', 1);
  if (appErr) throw appErr;

  console.log('Seed complete.');
  console.log(`  events:         ${eventRows.length}`);
  console.log(`  manual_inbound: ${manualRows.length}`);
  console.log(`  posted_rows:    ${postedRows.length}`);
  console.log(`  arc_pallets:    ${arcPalRows.length}`);
  console.log(`  completed_arcs: ${completedRows.length}`);
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
