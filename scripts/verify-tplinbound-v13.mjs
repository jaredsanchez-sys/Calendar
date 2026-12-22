// Dev-only Playwright smoke check for 3PL Inbound v1.3 (docs/3PL_INBOUND_SPEC.md §10): the manual
// Received status control, drag-to-reschedule chips, and the cleaner chip text/styles.
// NOT run in CI, NOT a jsdom replacement — it drives a real browser against a local `npm run dev`
// server for a visual/behavioral sanity check during manual QA.
//
// Safety: every Supabase REST call is intercepted by `stubSupabase` and served from the fixed
// in-memory fixtures below. Any non-GET request is short-circuited to `{}` before it reaches the
// network, so this script can NEVER write to a real database no matter what env it's pointed at.
//
// Usage:
//   npm run dev -- -p 3001 &            # start a dev server (uses .env.local's fake Supabase URL)
//   node scripts/verify-tplinbound-v13.mjs
//
// Requires the `playwright-core` devDependency (already in package.json) plus a local Chrome/
// Chromium binary — set PLAYWRIGHT_CHROME_PATH to override the default macOS Google Chrome path.
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const BASE = process.env.LH_VERIFY_BASE_URL || 'http://localhost:3001';
const CHROME_PATH = process.env.PLAYWRIGHT_CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'screenshots', 'tpl-v13');
fs.mkdirSync(OUT, { recursive: true });

const now = new Date('2026-12-21T12:00:00.000Z'); // a Monday

function tplRow(overrides) {
  return {
    po: '000', supplier: 'NutriSource SFP', location_code: 'ABONTARIO', arrival_date: '2026-12-22',
    type: 'tentative', cases: 10, pallets: null, weight_lb: null, line_count: 2, note: null,
    private_note: 'Ontario, CA', received: false, received_date: null,
    received_manual: null, received_manual_at: null,
    pickup_ref: null, pallet_dims: null, updated_by: null, updated_at: now.toISOString(),
    sheet_arrival_date: '2026-12-22', sheet_location_code: 'ABONTARIO',
    ...overrides,
  };
}

const locations = [
  { code: 'TQL', name: 'TQL Cross-Dock', color: '#2a9d8f', badge: 'TQL', address: '', sort_order: 0 },
  { code: 'ABONTARIO', name: 'AB Ontario, CA', color: '#3b82f6', badge: 'ONT', address: '', sort_order: 1 },
  { code: 'ABFTWORTH', name: 'AB Ft. Worth, TX', color: '#f59e0b', badge: 'FTW', address: '', sort_order: 2 },
];

let items = [
  tplRow({ po: '945', type: 'tentative', received: false, location_code: 'ABONTARIO', arrival_date: '2026-12-22' }),
  tplRow({ po: '946', type: 'confirmed', received: false, location_code: 'ABONTARIO', arrival_date: '2026-12-22', supplier: "Tuffy's" }),
  tplRow({ po: '950', type: 'confirmed', received: true, location_code: 'TQL', arrival_date: '2026-12-22', supplier: 'Misc Supplier' }),
];

function json(route, body, status = 200) {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

// `writeLog`, when passed, records every non-GET tpl_inbound request body (method + parsed JSON)
// so the drag/status-control checks below can assert exactly which fields a write touched — the
// request is still short-circuited to `{}` either way, so this script can never write to a real DB.
async function stubSupabase(page, writeLog) {
  await page.route('https://fake-test-project-nonexistent.supabase.co/**', async (route) => {
    const url = route.request().url();
    const method = route.request().method();
    if (method !== 'GET') {
      if (writeLog && url.includes('/rest/v1/tpl_inbound')) {
        let body = null;
        try { body = route.request().postDataJSON(); } catch { body = null; }
        if (Array.isArray(body)) body = body[0];
        writeLog.push({ url, method, body });
      }
      return json(route, {});
    }
    if (url.includes('/rest/v1/tpl_inbound')) return json(route, items);
    if (url.includes('/rest/v1/tpl_locations')) return json(route, locations);
    if (url.includes('/rest/v1/line_hours_items')) return json(route, []);
    if (url.includes('/rest/v1/line_hours_people')) return json(route, []);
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

async function openTpl(page) {
  await freezeClock(page);
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.click('[data-tab="tpl"]');
  await page.waitForSelector('#tplCalMonth .tpl-chip', { timeout: 10000 });
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(OUT, name) });
  console.log('saved', name);
}

function assertTrue(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
  console.log(`OK: ${msg}`);
}

async function run() {
  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });
  const writeLog = [];
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await stubSupabase(page, writeLog);
  await openTpl(page);
  await shot(page, 'month-overview.png');

  // ----- Chip styles: tentative / confirmed / received, plus the legend status key -----
  await shot(page, 'chip-tentative.png'); // 945 — dashed/transparent/italic TENT
  const chip945 = page.locator('[data-tplpo="945"]');
  const chip946 = page.locator('[data-tplpo="946"]');
  const chip950 = page.locator('[data-tplpo="950"]');
  assertTrue(((await chip945.getAttribute('class')) || '').includes('tpl-tentative'), '945 renders tpl-tentative');
  assertTrue(((await chip946.getAttribute('class')) || '').includes('tpl-confirmed'), '946 renders tpl-confirmed');
  assertTrue(((await chip950.getAttribute('class')) || '').includes('tpl-received'), '950 renders tpl-received');
  console.log(`chip text — 945 (tentative): "${await chip945.innerText()}"`);
  console.log(`chip text — 946 (confirmed): "${await chip946.innerText()}"`);
  console.log(`chip text — 950 (received): "${await chip950.innerText()}"`);
  await chip946.screenshot({ path: path.join(OUT, 'chip-confirmed.png') });
  await chip950.screenshot({ path: path.join(OUT, 'chip-received.png') });
  await chip945.screenshot({ path: path.join(OUT, 'chip-tentative-crop.png') });
  assertTrue(await page.locator('#tplStatusKey').isVisible(), 'the legend shows the status key (TENT/CONF/received samples)');
  await page.locator('#tplStatusKey').screenshot({ path: path.join(OUT, 'legend-status-key.png') });

  // ----- Status control: Tentative -> Confirmed -> Received -> back, via the popup -----
  writeLog.length = 0;
  await chip945.click();
  await page.waitForSelector('#tplEventOverlay.on');
  await shot(page, 'popup-status-control.png');
  assertTrue(await page.locator('[data-tplstatus="tentative"].on').count() === 1, 'popup opens with Tentative pressed for PO 945');
  await page.click('[data-tplstatus="confirmed"]');
  await page.waitForTimeout(100);
  const confWrite = writeLog.at(-1);
  console.log(`status-control: Tentative->Confirmed write = ${JSON.stringify(confWrite)}`);
  assertTrue(!!confWrite && Object.keys(confWrite.body || {}).every((k) => ['type', 'updated_by', 'updated_at'].includes(k)), 'Confirmed write touches only type/updated_by/updated_at');

  writeLog.length = 0;
  await page.click('[data-tplstatus="received"]');
  await page.waitForTimeout(100);
  const recvWrite = writeLog.at(-1);
  console.log(`status-control: ->Received write = ${JSON.stringify(recvWrite)}`);
  assertTrue(!!recvWrite && Object.keys(recvWrite.body || {}).sort().join(',') === 'received_manual,received_manual_at,updated_at,updated_by', 'Received write touches exactly received_manual/received_manual_at/updated_by/updated_at');
  await page.click('#tplEvCancel');
  await page.waitForSelector('#tplEventOverlay', { state: 'hidden' });

  // ----- Drag to reschedule: month view -----
  writeLog.length = 0;
  const dragChip = page.locator('#tplCalMonth [data-tplpo="946"]');
  const targetCell = page.locator('#tplCalMonth [data-tpldate="2026-12-23"]');
  await dragChip.dragTo(targetCell);
  await page.waitForTimeout(150);
  const monthDragWrite = writeLog.find((w) => w.url.includes('po=eq.946'));
  console.log(`drag(month): write = ${JSON.stringify(monthDragWrite)}`);
  assertTrue(!!monthDragWrite && Object.keys(monthDragWrite.body || {}).sort().join(',') === 'arrival_date,updated_at,updated_by', 'month drag writes exactly arrival_date/updated_by/updated_at');
  await shot(page, 'after-month-drag.png');
  assertTrue(!(await page.locator('#tplEventOverlay').evaluate((el) => el.classList.contains('on'))), 'dragging does not also open the popup');

  const toastText = await page.locator('#dbToast').innerText().catch(() => '');
  console.log(`drag(month): toast = "${toastText}"`);
  assertTrue(toastText.includes('Moved PO 946') && toastText.includes('Undo'), 'toast shows "Moved PO 946 ... Undo"');
  await shot(page, 'move-toast.png');

  writeLog.length = 0;
  await page.click('#dbToast button');
  await page.waitForTimeout(150);
  const undoWrite = writeLog.find((w) => w.url.includes('po=eq.946'));
  console.log(`drag(month): undo write = ${JSON.stringify(undoWrite)}`);
  assertTrue(!!undoWrite && Object.keys(undoWrite.body || {}).sort().join(',') === 'arrival_date,updated_at,updated_by', 'Undo writes exactly arrival_date/updated_by/updated_at');

  // ----- Same-day drop = 0 writes -----
  writeLog.length = 0;
  const sameCell = page.locator('#tplCalMonth [data-tpldate="2026-12-22"]');
  await page.locator('#tplCalMonth [data-tplpo="946"]').dragTo(sameCell);
  await page.waitForTimeout(150);
  assertTrue(writeLog.length === 0, 'dropping a chip on its own day makes 0 writes');

  // ----- Drag to reschedule: week view, different lane -----
  await page.click('[data-tplview="week"]');
  await page.waitForTimeout(100);
  await shot(page, 'week-overview.png');
  writeLog.length = 0;
  const weekChip = page.locator('#tplCalWeek [data-tplpo="946"]');
  const weekTargetCell = page.locator('#tplCalWeek .tpl-week-row').nth(1).locator('[data-tpldate="2026-12-24"]');
  await weekChip.dragTo(weekTargetCell);
  await page.waitForTimeout(150);
  const weekDragWrite = writeLog.find((w) => w.url.includes('po=eq.946'));
  console.log(`drag(week, different lane): write = ${JSON.stringify(weekDragWrite)}`);
  assertTrue(!!weekDragWrite && Object.keys(weekDragWrite.body || {}).sort().join(',') === 'arrival_date,updated_at,updated_by', 'week drag onto a different lane still writes date-only, never location');
  await shot(page, 'after-week-drag.png');

  try { await ctx.close(); } catch (e) { console.log('ctx.close() warning:', e.message); }
  try { await browser.close(); } catch (e) { console.log('browser.close() warning:', e.message); }
}

run().catch((e) => { console.error(e); process.exit(1); });
