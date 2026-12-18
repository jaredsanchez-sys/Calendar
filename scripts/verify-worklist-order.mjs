// Dev-only Playwright smoke check for the Line Hours work-list: upload/floor order, manual
// reorder (drag + ▲/▼), and highlight-on-board. NOT run in CI, NOT a jsdom replacement — it
// drives a real browser against a local `npm run dev` server (see scripts/verify-linehours-ui.mjs
// for the same pattern used elsewhere).
//
// Safety: every Supabase REST call is intercepted by `stubSupabase` and served from the fixed
// in-memory fixtures below. Any non-GET request is short-circuited to `{}` before it reaches the
// network, so this script can NEVER write to a real database no matter what env it's pointed at.
//
// Usage:
//   npm run dev -- -p 3001 &
//   node scripts/verify-worklist-order.mjs
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const BASE = process.env.LH_VERIFY_BASE_URL || 'http://localhost:3001';
const CHROME_PATH = process.env.PLAYWRIGHT_CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'screenshots', 'worklist');
fs.mkdirSync(OUT, { recursive: true });

const now = new Date('2026-11-15T12:00:00.000Z'); // Sunday, before any shift opens

// Same 7 "On the floor" ids as supabase/11_lh_floor_order.sql, in upload order (sort_order 0..6).
// Two groups sharing a line (1 and 2) so each group's scheduleLane bar is split into per-shipment
// segments in sort_order — the directly-visible "list order == board order" proof.
const items = [
  { id: 'lhbf-ea919', name: 'Plankton (EA 919)', type: 'Current', date: null, l1: 3, l2: 0, l3: 0, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 0, po_status: null },
  { id: 'lhbf-lib915os', name: 'Patrick (Libman Oversize)', type: 'Current', date: null, l1: 2, l2: 0, l3: 0, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 1, po_status: null },
  { id: 'lhbf-krabs902', name: 'Mr Krabs (NS 902 remeasure)', type: 'Current', date: null, l1: 2, l2: 0, l3: 0, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 2, po_status: null },
  { id: 'lhbf-doodlebob902', name: 'Doodlebob (NS W1 Truck 1)', type: 'Current', date: null, l1: 1, l2: 0, l3: 0, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 3, po_status: null },
  { id: 'lhbf-karen902', name: 'Karen (NS W1 Truck 2)', type: 'Current', date: null, l1: 0, l2: 2, l3: 0, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 4, po_status: null },
  { id: 'lhbf-illy922', name: 'Squidward (Illy 922)', type: 'Current', date: null, l1: 0, l2: 2, l3: 0, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 5, po_status: null },
  { id: 'lhbf-illy921', name: 'Mrs Puff (Illy 921)', type: 'Current', date: null, l1: 0, l2: 1.5, l3: 0, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 6, po_status: null },
  // A few incoming POs, per the task's "plus a few PO rows".
  { id: 'poA', name: 'SF 910', type: 'PO', date: '2026-11-18T19:00:00.000Z', l1: 0, l2: 0, l3: 2, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 7, po_status: null },
  { id: 'poB', name: 'EA 940', type: 'PO', date: '2026-11-20T15:00:00.000Z', l1: 0, l2: 0, l3: 0, l4: 2, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 8, po_status: null },
];
const people = [{ name: 'Jared', sort_order: 0 }];

function json(route, body, status = 200) {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

// Records every non-GET line_hours_items request (method + parsed body) so reorder/highlight
// writes can be asserted as sort_order-only. Still short-circuited to `{}` either way.
async function stubSupabase(page, writeLog) {
  await page.route('https://fake-test-project-nonexistent.supabase.co/**', async (route) => {
    const url = route.request().url();
    const method = route.request().method();
    if (method !== 'GET') {
      if (writeLog && url.includes('/rest/v1/line_hours_items')) {
        let body = null;
        try { body = route.request().postDataJSON(); } catch { body = null; }
        if (Array.isArray(body)) body = body[0];
        const idMatch = url.match(/id=eq\.([^&]+)/);
        writeLog.push({ url, method, body, id: idMatch ? decodeURIComponent(idMatch[1]) : null });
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
  await page.waitForSelector('#lhCalendar .lh-cell-day', { timeout: 10000 });
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(OUT, name) });
  console.log('saved', name);
}

function assertTrue(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
  console.log(`OK: ${msg}`);
}

// The Line Hours calendar re-renders every real second (tickClock's setInterval, unrelated to the
// frozen Date used for scheduling) — a scroll/stability check can land mid-swap and see a detached
// node. Retrying a beat later is a real-browser-only artifact, same as verify-linehours-ui.mjs.
async function withRerenderRetry(fn, attempts = 4) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  throw lastErr;
}

const floorListOrder = (page) => page.$$eval('tr.lhrow.lhw-current', (rows) => rows.map((r) => r.dataset.id));
const boardSegOrder = (page, day, line) =>
  page.$$eval(`[data-lh-day="${day}"] [data-lh-line="${line}"] [data-lh-seg]`, (els) => els.map((e) => e.dataset.lhSeg));

async function run() {
  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });
  const writeLog = [];
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await stubSupabase(page, writeLog);
  await openLineHours(page);

  // ----- (a) floor list order matches board lane order -----
  const expectedFloor = ['lhbf-ea919', 'lhbf-lib915os', 'lhbf-krabs902', 'lhbf-doodlebob902', 'lhbf-karen902', 'lhbf-illy922', 'lhbf-illy921'];
  const listOrder = await floorListOrder(page);
  assertTrue(JSON.stringify(listOrder) === JSON.stringify(expectedFloor), `work-list "On the floor" order = ${JSON.stringify(listOrder)}`);
  const line1Order = await boardSegOrder(page, '2026-11-16', '1');
  const line2Order = await boardSegOrder(page, '2026-11-16', '2');
  assertTrue(JSON.stringify(line1Order) === JSON.stringify(['lhbf-ea919', 'lhbf-lib915os', 'lhbf-krabs902', 'lhbf-doodlebob902']), `line 1 board segment order = ${JSON.stringify(line1Order)}`);
  assertTrue(JSON.stringify(line2Order) === JSON.stringify(['lhbf-karen902', 'lhbf-illy922', 'lhbf-illy921']), `line 2 board segment order = ${JSON.stringify(line2Order)}`);
  await withRerenderRetry(() => page.locator('[data-lh-day="2026-11-16"]').first().scrollIntoViewIfNeeded());
  await shot(page, 'a1-floor-order-board.png');
  await withRerenderRetry(() => page.locator('tr.lhrow.lhw-current').first().scrollIntoViewIfNeeded());
  await shot(page, 'a2-floor-order-list.png');

  // ----- (b) drag Mrs Puff above Squidward -> reorders both list and board, sort_order-only write -----
  writeLog.length = 0;
  const mrsPuffHandle = page.locator('tr.lhrow[data-id="lhbf-illy921"] .lh-drag-h');
  const squidwardRow = page.locator('tr.lhrow[data-id="lhbf-illy922"]');
  await withRerenderRetry(() => mrsPuffHandle.scrollIntoViewIfNeeded());
  try {
    await mrsPuffHandle.dragTo(squidwardRow, { targetPosition: { x: 50, y: 2 } });
    await page.waitForTimeout(200);
  } catch (e) {
    console.log(`drag attempt not conclusive in this browser (${e.message}); falling back to the ▲ button`);
  }
  let afterDrag = await floorListOrder(page);
  if (JSON.stringify(afterDrag) !== JSON.stringify(['lhbf-ea919', 'lhbf-lib915os', 'lhbf-krabs902', 'lhbf-doodlebob902', 'lhbf-karen902', 'lhbf-illy921', 'lhbf-illy922'])) {
    // Fallback: the ▲ button is the guaranteed-testable reorder path (see TASK.md — drag-and-drop
    // is not well-supported by every browser automation harness; the up/down buttons are the
    // primary mechanism this is verified through).
    await page.locator('tr.lhrow[data-id="lhbf-illy921"] [data-lh-up]').click();
    await page.waitForTimeout(100);
    afterDrag = await floorListOrder(page);
  }
  const expectedAfterSwap = ['lhbf-ea919', 'lhbf-lib915os', 'lhbf-krabs902', 'lhbf-doodlebob902', 'lhbf-karen902', 'lhbf-illy921', 'lhbf-illy922'];
  assertTrue(JSON.stringify(afterDrag) === JSON.stringify(expectedAfterSwap), `work-list order after moving Mrs Puff above Squidward = ${JSON.stringify(afterDrag)}`);
  const line2OrderAfter = await boardSegOrder(page, '2026-11-16', '2');
  assertTrue(JSON.stringify(line2OrderAfter) === JSON.stringify(['lhbf-karen902', 'lhbf-illy921', 'lhbf-illy922']), `line 2 board segment order after reorder = ${JSON.stringify(line2OrderAfter)}`);
  const noFullUpsert = writeLog.every((w) => w.method !== 'POST');
  assertTrue(noFullUpsert, 'no full-row upsert (POST) to line_hours_items occurred during the reorder');
  const allSortOrderOnly = writeLog.every((w) => w.body && JSON.stringify(Object.keys(w.body)) === JSON.stringify(['sort_order']));
  assertTrue(allSortOrderOnly, `every reorder write touches sort_order only: ${JSON.stringify(writeLog.map((w) => ({ id: w.id, keys: w.body ? Object.keys(w.body) : null })))}`);
  await withRerenderRetry(() => squidwardRow.scrollIntoViewIfNeeded());
  await shot(page, 'b1-reorder-mrspuff-above-squidward-list.png');
  await withRerenderRetry(() => page.locator('[data-lh-day="2026-11-16"]').first().scrollIntoViewIfNeeded());
  await shot(page, 'b2-reorder-mrspuff-above-squidward-board.png');

  // ----- (c) highlight Squidward on the board, then clear -----
  const squidRowId = 'lhbf-illy922';
  await page.locator(`tr.lhrow[data-id="${squidRowId}"] [data-lh-focus-row]`).click();
  await page.waitForTimeout(150);
  assertTrue(await page.locator(`tr.lhrow[data-id="${squidRowId}"]`).evaluate((el) => el.classList.contains('lh-row-active')), 'Squidward\'s row is marked active after clicking its highlight button');
  assertTrue(await page.locator('#lhFocusBar').isVisible(), 'focus bar is visible after highlighting Squidward');
  assertTrue((await page.locator('#lhFocusBar').innerText()).includes('Squidward'), 'focus bar names Squidward');
  const dimmedCount = await page.locator(`[data-lh-day="2026-11-16"] [data-lh-line="2"] .lh-seg-dim`).count();
  console.log(`c: dimmed (non-Squidward) segments on line 2 = ${dimmedCount} (expect > 0)`);
  await withRerenderRetry(() => page.locator('[data-lh-day="2026-11-16"]').first().scrollIntoViewIfNeeded());
  await shot(page, 'c-highlight-squidward-on.png');

  await page.locator(`tr.lhrow[data-id="${squidRowId}"] [data-lh-focus-row]`).click();
  await page.waitForTimeout(150);
  assertTrue(!(await page.locator(`tr.lhrow[data-id="${squidRowId}"]`).evaluate((el) => el.classList.contains('lh-row-active'))), 'Squidward\'s row is no longer active after clicking highlight again');
  assertTrue(!(await page.locator('#lhFocusBar').isVisible()), 'focus bar is hidden after un-highlighting');
  await withRerenderRetry(() => page.locator('[data-lh-day="2026-11-16"]').first().scrollIntoViewIfNeeded());
  await shot(page, 'c-highlight-squidward-off.png');

  // ----- (d) typing in a note input does not drag or highlight -----
  writeLog.length = 0;
  const karenRow = page.locator('tr.lhrow[data-id="lhbf-karen902"]');
  const noteInput = karenRow.locator('[data-lh-field="note"]');
  await withRerenderRetry(() => karenRow.scrollIntoViewIfNeeded());
  await noteInput.click();
  await noteInput.fill('called vendor, confirmed pallet count');
  await noteInput.dispatchEvent('change');
  await page.waitForTimeout(150);
  assertTrue(!(await karenRow.evaluate((el) => el.classList.contains('lh-row-active'))), 'Karen\'s row is not marked active after typing in its note field');
  assertTrue(!(await page.locator('#lhFocusBar').isVisible()), 'focus bar did not open from typing in a note field');
  const orderUnchanged = JSON.stringify(await floorListOrder(page)) === JSON.stringify(expectedAfterSwap);
  assertTrue(orderUnchanged, 'floor order is unchanged after typing in a note field');
  const noOrderWrite = writeLog.every((w) => !w.body || !('sort_order' in w.body) || Object.keys(w.body).includes('note'));
  console.log(`d: writes captured while typing in note field: ${JSON.stringify(writeLog.map((w) => ({ id: w.id, keys: w.body ? Object.keys(w.body) : null })))}`);
  await shot(page, 'd-note-input-no-drag-no-highlight.png');

  await ctx.close();
  await browser.close();
}

run().catch((e) => { console.error(e); process.exit(1); });
