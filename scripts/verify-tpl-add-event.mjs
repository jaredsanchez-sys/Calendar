// Dev-only Playwright smoke check for 3PL Inbound's "+ Add event" (docs/TASK.md: add a PO by hand
// via the toolbar button, an empty month day-cell, or an empty week location-lane cell; a read-only
// PO-info panel; the duplicate-PO flag catching a hand-added row).
// NOT run in CI, NOT a jsdom replacement — it drives a real browser against a local `npm run dev`
// server for a visual/behavioral sanity check during manual QA.
//
// Safety: every Supabase REST call is intercepted by `stubSupabase` and served from the fixed
// in-memory fixtures below. Any non-GET request is short-circuited to `{}` before it reaches the
// network (and logged), so this script can NEVER write to a real database no matter what env it's
// pointed at. The one exception we WANT to see fire is the single insert on Save — asserted below.
//
// Usage:
//   npm run dev -- -p 3001 &            # start a dev server (uses .env.local's fake Supabase URL)
//   node scripts/verify-tpl-add-event.mjs
//
// Requires the `playwright-core` devDependency (already in package.json) plus a local Chrome/
// Chromium binary — set PLAYWRIGHT_CHROME_PATH to override the default macOS Google Chrome path.
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const BASE = process.env.LH_VERIFY_BASE_URL || 'http://localhost:3001';
const CHROME_PATH = process.env.PLAYWRIGHT_CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'screenshots', 'tpl-add-event');
fs.mkdirSync(OUT, { recursive: true });

const now = new Date('2026-12-21T12:00:00.000Z'); // a Monday

function tplRow(overrides) {
  return {
    po: '000', supplier: 'NutriSource SFP', location_code: 'ABONTARIO', arrival_date: '2026-12-29',
    type: 'tentative', cases: 10, pallets: null, weight_lb: null, line_count: 2, note: null,
    private_note: 'Ontario, CA', received: false, received_date: null,
    received_manual: null, received_manual_at: null,
    pickup_ref: null, pallet_dims: null, updated_by: null, updated_at: now.toISOString(),
    sheet_arrival_date: '2026-12-29', sheet_location_code: 'ABONTARIO',
    ...overrides,
  };
}

function eventRow(overrides) {
  return {
    id: 1, type: 'inbound', date: '2026-12-29', ship: '', po: null, l1: null, l2: null, l3: null,
    pallets: null, weight: null, bol: null, truck_arcs: [], shipped: false, shipped_at: null,
    notes: null, completed: false, linked_from: null, is_bid: false, sort_order: 0,
    ...overrides,
  };
}

const locations = [
  { code: 'TQL', name: 'TQL Cross-Dock', color: '#2a9d8f', badge: 'TQL', address: '', sort_order: 0 },
  { code: 'ABONTARIO', name: 'AB Ontario, CA', color: '#3b82f6', badge: 'ONT', address: '', sort_order: 1 },
  { code: 'ABFTWORTH', name: 'AB Ft. Worth, TX', color: '#f59e0b', badge: 'FTW', address: '', sort_order: 2 },
];

// PO 950 lives both on the ARC calendar (inbound event) and on 3PL Inbound already — typing it into
// the Add popup should surface the "already on" warning, not the po_lookup info panel.
let tplItems = [
  tplRow({ po: '950', location_code: 'TQL', arrival_date: '2026-12-29', type: 'confirmed', supplier: "Tuffy's" }),
];
let events = [
  eventRow({ id: 1, type: 'inbound', date: '2026-12-29', po: "Tuffy's 950 8am" }),
];

// po_lookup rows (supabase/15_po_lookup.sql) — keyed on the stripped PO number. PO 123 has info;
// PO 777 has none, so the add popup should fall back to the "fills in within 5 min" message.
const poLookup = {
  123: {
    po: '123', supplier: 'Acme Co', cases: 42, line_count: 3, private_note: 'Dock 7, call ahead',
    arrival_date: null, received: false, updated_at: now.toISOString(),
  },
};

function json(route, body, status = 200) {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

async function stubSupabase(page, writeLog) {
  await page.route('https://fake-test-project-nonexistent.supabase.co/**', async (route) => {
    const url = route.request().url();
    const method = route.request().method();
    if (method !== 'GET') {
      const body = route.request().postData();
      writeLog.push({ url, method, body });
      return json(route, {});
    }
    if (url.includes('/rest/v1/po_lookup')) {
      const m = url.match(/po=eq\.([^&]+)/);
      const po = m ? decodeURIComponent(m[1]) : null;
      const row = po && poLookup[po];
      return json(route, row ? [row] : []);
    }
    if (url.includes('/rest/v1/tpl_inbound')) return json(route, tplItems);
    if (url.includes('/rest/v1/tpl_locations')) return json(route, locations);
    if (url.includes('/rest/v1/line_hours_items')) return json(route, []);
    if (url.includes('/rest/v1/line_hours_people')) return json(route, []);
    if (url.includes('/rest/v1/line_hours_blackouts')) return json(route, []);
    if (url.includes('/rest/v1/app_state')) return json(route, {});
    if (url.includes('/rest/v1/events')) return json(route, events);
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

async function closeAddPopup(page) {
  if (await page.locator('#tplAddOverlay.on').count()) {
    await page.click('#tplAddCancel');
    await page.waitForSelector('#tplAddOverlay', { state: 'detached' }).catch(() => {});
    await page.waitForFunction(() => !document.querySelector('#tplAddOverlay')?.classList.contains('on'));
  }
}

async function run() {
  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });
  const writeLog = [];
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
  const page = await ctx.newPage();
  await stubSupabase(page, writeLog);
  await openTpl(page);

  // ----- 0 writes on page load -----
  assertTrue(writeLog.length === 0, 'booting the app and rendering the 3PL tab makes 0 writes');

  // ----- Way in #1: the toolbar button -----
  await page.click('#tplAddEventBtn');
  await page.waitForSelector('#tplAddOverlay.on');
  assertTrue((await page.locator('#tplAddDate').inputValue()) === '2026-12-21', 'button opens the popup prefilled with today');
  await shot(page, 'add-button-popup.png');
  await closeAddPopup(page);

  // ----- Way in #2: an empty month day-cell -----
  const emptyMonthCell = page.locator('#tplCalMonth [data-tpldate="2026-12-25"]');
  await emptyMonthCell.click();
  await page.waitForSelector('#tplAddOverlay.on');
  assertTrue((await page.locator('#tplAddDate').inputValue()) === '2026-12-25', 'empty month cell prefills that date');
  await shot(page, 'month-cell-prefill.png');
  await closeAddPopup(page);
  // Clicking an existing chip must still open the edit popup, not Add.
  await page.click('[data-tplpo="950"]');
  await page.waitForSelector('#tplEventOverlay.on');
  assertTrue(!(await page.locator('#tplAddOverlay').evaluate((el) => el.classList.contains('on'))), 'clicking a chip opens the edit popup, not Add');
  await page.click('#tplEvCancel');
  await page.waitForFunction(() => !document.querySelector('#tplEventOverlay')?.classList.contains('on'));

  // ----- Way in #3: an empty week location-lane cell -----
  await page.click('[data-tplview="week"]');
  await page.waitForSelector('#tplCalWeek:not([style*="display: none"])');
  const ftwCell = page.locator('#tplCalWeek .tpl-week-row [data-tplloc="ABFTWORTH"][data-tpldate="2026-12-23"]');
  await ftwCell.click();
  await page.waitForSelector('#tplAddOverlay.on');
  assertTrue((await page.locator('#tplAddDate').inputValue()) === '2026-12-23', 'empty week lane cell prefills the date');
  assertTrue((await page.locator('#tplAddLocation').inputValue()) === 'ABFTWORTH', 'empty week lane cell prefills that lane\'s location');
  await shot(page, 'week-lane-prefill.png');
  await closeAddPopup(page);
  await page.click('[data-tplview="month"]');

  // ----- PO info panel: found via po_lookup -----
  await page.click('#tplAddEventBtn');
  await page.waitForSelector('#tplAddOverlay.on');
  await page.fill('#tplAddPo', '123');
  await page.waitForSelector('#tplAddPoInfo:has-text("Acme Co")', { timeout: 2000 });
  const infoText = await page.locator('#tplAddPoInfo').innerText();
  console.log(`info panel text: "${infoText}"`);
  assertTrue(infoText.includes('Acme Co') && infoText.includes('42') && infoText.includes('Dock 7'), 'info panel shows supplier/cases/note from po_lookup');
  assertTrue(!(await page.locator('#tplAddSave').isDisabled()), 'Save stays enabled for a found-but-new PO');
  await shot(page, 'po-info-panel.png');
  await closeAddPopup(page);

  // ----- PO info panel: not found / no table -> 5-min fallback, never blocks Save -----
  await page.click('#tplAddEventBtn');
  await page.waitForSelector('#tplAddOverlay.on');
  await page.fill('#tplAddPo', '777');
  await page.waitForSelector('#tplAddPoInfo:has-text("fills in within 5 min")', { timeout: 2000 });
  assertTrue(!(await page.locator('#tplAddSave').isDisabled()), 'Save stays enabled for an unknown PO (fallback never blocks)');
  await shot(page, 'po-info-fallback.png');
  await closeAddPopup(page);

  // ----- Duplicate warning: PO 950 is already a loaded 3PL row -----
  await page.click('#tplAddEventBtn');
  await page.waitForSelector('#tplAddOverlay.on');
  await page.fill('#tplAddPo', '950');
  await page.waitForSelector('#tplAddPoInfo:has-text("already on")', { timeout: 2000 });
  const dupText = await page.locator('#tplAddPoInfo').innerText();
  console.log(`duplicate-950 panel text: "${dupText}"`);
  assertTrue(dupText.includes('950') && dupText.includes('already on'), 'typing an already-loaded PO shows the "already on" warning');
  assertTrue(await page.locator('#tplAddSave').isDisabled(), 'Save is disabled while the typed PO is already loaded');
  await shot(page, 'duplicate-950.png');
  await page.click('#tplAddOpenExisting');
  await page.waitForSelector('#tplEventOverlay.on');
  assertTrue((await page.locator('#tplEvTitle').innerText()).includes('950'), '"Open it" jumps straight to PO 950\'s edit popup');
  await page.click('#tplEvCancel');
  await page.waitForFunction(() => !document.querySelector('#tplEventOverlay')?.classList.contains('on'));

  // ----- Successful save: new PO 99999 at TQL -----
  const writesBeforeSave = writeLog.length;
  await page.click('#tplAddEventBtn');
  await page.waitForSelector('#tplAddOverlay.on');
  await page.fill('#tplAddPo', '99999');
  await page.selectOption('#tplAddLocation', 'TQL');
  await page.fill('#tplAddDate', '2026-12-29');
  await page.click('#tplAddSave');
  await page.waitForFunction(() => !document.querySelector('#tplAddOverlay')?.classList.contains('on'));
  await page.waitForSelector('[data-tplpo="99999"]');
  await shot(page, 'after-save-chip.png');

  const writesDuringSave = writeLog.slice(writesBeforeSave);
  assertTrue(writesDuringSave.length === 1, `exactly one write happened during Save (saw ${writesDuringSave.length})`);
  const insertUrl = writesDuringSave[0].url;
  assertTrue(insertUrl.includes('/rest/v1/tpl_inbound'), `the one write hit tpl_inbound (saw ${insertUrl})`);
  assertTrue(writesDuringSave[0].method === 'POST', `the one write was an insert, not an upsert/update (method was ${writesDuringSave[0].method})`);
  const insertPayload = JSON.parse(writesDuringSave[0].body);
  const expectedKeys = ['po', 'location_code', 'arrival_date', 'type', 'note', 'updated_by', 'updated_at'].sort();
  const actualKeys = Object.keys(insertPayload).sort();
  assertTrue(JSON.stringify(actualKeys) === JSON.stringify(expectedKeys), `insert payload has exactly the expected keys (saw ${actualKeys.join(',')})`);
  assertTrue(insertPayload.po === '99999' && insertPayload.location_code === 'TQL' && insertPayload.arrival_date === '2026-12-29' && insertPayload.type === 'tentative', 'insert payload values match what was typed');

  // ----- Whole flow total: only that one write, ever -----
  console.log('full write log:', JSON.stringify(writeLog, null, 2));
  assertTrue(writeLog.length === 1, `the entire scripted flow (opening popups, typing, cancelling) made exactly 1 write total (saw ${writeLog.length})`);

  try { await ctx.close(); } catch (e) { console.log('ctx.close() warning:', e.message); }
  try { await browser.close(); } catch (e) { console.log('browser.close() warning:', e.message); }
}

run().catch((e) => { console.error(e); process.exit(1); });
