// Dev-only Playwright smoke check for the Line Hours work-list name-truncation fix (see
// lib/prototype.ts's lhw-name textarea / lhGrowName / app/globals.css's .lhw-name + .lhw-badges).
// NOT run in CI, NOT a jsdom replacement — it drives a real browser against a local `npm run dev`
// server (same pattern as scripts/verify-worklist-order.mjs).
//
// Safety: every Supabase REST call is intercepted by `stubSupabase` and served from the fixed
// in-memory fixtures below. Any non-GET request is short-circuited to `{}` before it reaches the
// network, so this script can NEVER write to a real database no matter what env it's pointed at.
//
// Usage:
//   npm run dev -- -p 3001 &
//   node scripts/verify-name-truncation.mjs
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const BASE = process.env.LH_VERIFY_BASE_URL || 'http://localhost:3001';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'screenshots', 'name-truncation');
fs.mkdirSync(OUT, { recursive: true });

const now = new Date('2026-11-15T12:00:00.000Z'); // Sunday, before any shift opens

// The four required test names, split across "On the floor" (Current) and "Incoming" (PO) —
// truncation was worst on Incoming rows because the PO arrival-status dropdown eats extra width.
const LONG_40 = 'Mermaid Man And Barnacle Boy Shipment #1';
const items = [
  { id: 'floor-pearl', name: 'Pearl (Illy 923)', type: 'Current', date: null, l1: 2, l2: 0, l3: 0, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 0, po_status: null },
  { id: 'floor-doodlebob', name: 'Doodlebob (NS W1 Truck 1)', type: 'Current', date: null, l1: 1, l2: 0, l3: 0, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 1, po_status: null },
  { id: 'inc-patrick', name: 'Patrick (Libman Oversize)', type: 'PO', date: '2026-11-20T15:00:00.000Z', l1: 0, l2: 0, l3: 2, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 2, po_status: null },
  { id: 'inc-long40', name: LONG_40, type: 'PO', date: '2026-11-21T15:00:00.000Z', l1: 0, l2: 0, l3: 0, l4: 2, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 3, po_status: null },
];
const people = [{ name: 'Jared', sort_order: 0 }];

function json(route, body, status = 200) {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

// Records every non-GET line_hours_items request (method + parsed body) so the name-edit write
// can be compared against the full-row upsert shape it has always used (see lhSaveItem/
// db.upsertLineHoursItem — intentionally unchanged by this fix).
async function stubSupabase(page, writeLog) {
  await page.route('https://fake-test-project-nonexistent.supabase.co/**', async (route) => {
    const url = route.request().url();
    const method = route.request().method();
    if (method !== 'GET') {
      if (writeLog && url.includes('/rest/v1/line_hours_items')) {
        let body = null;
        try { body = route.request().postDataJSON(); } catch { body = null; }
        if (Array.isArray(body)) body = body[0];
        writeLog.push({ url, method, body });
      }
      return json(route, {});
    }
    if (url.includes('/rest/v1/line_hours_items')) return json(route, items);
    if (url.includes('/rest/v1/line_hours_people')) return json(route, people);
    if (url.includes('/rest/v1/line_hours_blackouts')) return json(route, []);
    if (url.includes('/rest/v1/app_state')) return json(route, {});
    if (url.includes('/rest/v1/events')) return json(route, []);
    if (url.includes('/rest/v1/manual_inbound')) return json(route, []);
    if (url.includes('/rest/v1/posted_rows')) return json(route, []);
    if (url.includes('/rest/v1/arc_pallets')) return json(route, []);
    if (url.includes('/rest/v1/completed_arcs')) return json(route, []);
    return json(route, []);
  });
}

async function freezeClock(page) {
  await page.addInitScript(`{
    const FAKE_NOW = ${now.getTime()};
    const RealDate = Date;
    class FakeDate extends RealDate {
      constructor(...args) { super(...(args.length ? args : [FAKE_NOW])); }
      static now() { return FAKE_NOW; }
    }
    globalThis.Date = FakeDate;
  }`);
}

async function openLineHours(page) {
  await freezeClock(page);
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.click('[data-tab="linehours"]');
  await page.waitForSelector('#lhItemsTbl textarea.lhw-name', { timeout: 10000 });
}

function assertTrue(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
  console.log(`OK: ${msg}`);
}

// Not clipped == no horizontal OR vertical overflow: the full name must be visible without
// clicking, whether it fits on one line or wraps to two.
const nameClipInfo = (page) => page.$$eval('#lhItemsTbl textarea.lhw-name', (els) =>
  els.map((el) => ({
    id: el.closest('tr').dataset.id,
    value: el.value,
    clippedX: el.scrollWidth > el.clientWidth + 1,
    clippedY: el.scrollHeight > el.clientHeight + 1,
  }))
);

async function checkNoClipping(page, label) {
  const info = await nameClipInfo(page);
  for (const row of info) {
    assertTrue(!row.clippedX && !row.clippedY, `${label}: "${row.value}" (${row.id}) is not clipped`);
  }
  return info;
}

async function run(viewportWidth) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const writeLog = [];
  const ctx = await browser.newContext({ viewport: { width: viewportWidth, height: 900 } });
  const page = await ctx.newPage();
  await stubSupabase(page, writeLog);
  await openLineHours(page);
  await page.locator('#lhItemsTbl').scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);

  await checkNoClipping(page, `at ${viewportWidth}px`);
  await page.screenshot({ path: path.join(OUT, `names-${viewportWidth}.png`) });
  console.log(`saved names-${viewportWidth}.png`);

  if (viewportWidth === 1440) {
    // ----- edit a name inline and confirm the write payload shape is unchanged -----
    writeLog.length = 0;
    const doodlebobName = page.locator('tr.lhrow[data-id="floor-doodlebob"] textarea.lhw-name');
    await doodlebobName.fill('Doodlebob (NS W1 Truck 1) — RENAMED');
    await doodlebobName.blur();
    await page.waitForTimeout(150);
    assertTrue(writeLog.length === 1, `exactly one write fired for the name edit (got ${writeLog.length})`);
    const w = writeLog[0];
    assertTrue(w.method === 'POST', `name edit upserts via POST (full-row upsert, same as before), got ${w.method}`);
    assertTrue(w.body && w.body.name === 'Doodlebob (NS W1 Truck 1) — RENAMED', `write payload carries the new name: ${JSON.stringify(w.body && w.body.name)}`);
    assertTrue(w.body && w.body.id === 'floor-doodlebob', 'write payload is keyed to the edited row');
    // Same full-row upsert shape lhSaveItem has always produced — not a narrowed "name-only" write.
    const expectedKeys = ['id', 'name', 'type', 'date', 'l1', 'l2', 'l3', 'l4', 'priority', 'done_l1', 'done_l2', 'done_l3', 'done_l4', 'updated_by', 'updated_at', 'note', 'sort_order', 'po_status'].sort();
    const gotKeys = Object.keys(w.body).sort();
    assertTrue(JSON.stringify(gotKeys) === JSON.stringify(expectedKeys), `write payload keys unchanged: ${JSON.stringify(gotKeys)}`);
    console.log('write payload:', JSON.stringify(w.body));

    // The textarea still wraps/grows instead of clipping after the edit.
    await checkNoClipping(page, 'after inline edit');
  }

  await ctx.close();
  await browser.close();
}

async function main() {
  await run(1440);
  await run(1280);
}

main().catch((e) => { console.error(e); process.exit(1); });
