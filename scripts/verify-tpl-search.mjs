// Dev-only Playwright smoke check for the 3PL Inbound search box (docs/TASK.md: "Search box on
// the 3PL Inbound tab").
// NOT run in CI, NOT a jsdom replacement — it drives a real browser against a local `npm run dev`
// server for a visual/behavioral sanity check during manual QA.
//
// Safety: every Supabase REST call is intercepted by `stubSupabase` and served from the fixed
// in-memory fixtures below. Any non-GET request is short-circuited to `{}` before it reaches the
// network, so this script can NEVER write to a real database no matter what env it's pointed at.
//
// Usage:
//   npm run dev -- -p 3001 &            # start a dev server (uses .env.local's fake Supabase URL)
//   node scripts/verify-tpl-search.mjs
//
// Requires the `playwright-core` devDependency (already in package.json) plus a local Chrome/
// Chromium binary — set PLAYWRIGHT_CHROME_PATH to override the default macOS Google Chrome path.
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const BASE = process.env.LH_VERIFY_BASE_URL || 'http://localhost:3001';
const CHROME_PATH = process.env.PLAYWRIGHT_CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'screenshots', 'tpl-search');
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

const locations = [
  { code: 'TQL', name: 'TQL Cross-Dock', color: '#2a9d8f', badge: 'TQL', address: '', sort_order: 0 },
  { code: 'ABONTARIO', name: 'AB Ontario, CA', color: '#3b82f6', badge: 'ONT', address: '', sort_order: 1 },
  { code: 'ABFTWORTH', name: 'AB Ft. Worth, TX', color: '#f59e0b', badge: 'FTW', address: '', sort_order: 2 },
];

// PO 945/946 land in December (the month shown on load); PO 941 lands in January, so clicking it
// from the results list exercises the "jumps to another month" requirement.
let tplItems = [
  tplRow({ po: '945', location_code: 'ABONTARIO', arrival_date: '2026-12-29', type: 'tentative', supplier: "Tuffy's" }),
  tplRow({ po: '946', location_code: 'ABONTARIO', arrival_date: '2026-12-29', type: 'confirmed', supplier: "Tuffy's" }),
  tplRow({ po: '941', location_code: 'ABFTWORTH', arrival_date: '2027-01-04', type: 'tentative', supplier: "Tuffy's" }),
  tplRow({ po: '200', location_code: 'TQL', arrival_date: '2026-12-22', type: 'tentative', supplier: 'Acme Co' }),
];

function json(route, body, status = 200) {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

async function stubSupabase(page, writeLog) {
  await page.route('https://fake-test-project-nonexistent.supabase.co/**', async (route) => {
    const url = route.request().url();
    const method = route.request().method();
    if (method !== 'GET') {
      if (writeLog) writeLog.push({ url, method });
      return json(route, {});
    }
    if (url.includes('/rest/v1/tpl_inbound')) return json(route, tplItems);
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
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
  const page = await ctx.newPage();
  await stubSupabase(page, writeLog);
  await openTpl(page);

  // ----- 0 writes on page load -----
  assertTrue(writeLog.length === 0, 'booting the app and rendering the 3PL tab makes 0 writes');

  // ----- Empty box: input present, placeholder matches spec, clear button + results list hidden -----
  const search = page.locator('#tplSearch');
  assertTrue(await search.isVisible(), 'the search box is visible on the 3PL tab');
  const placeholder = await search.getAttribute('placeholder');
  assertTrue(placeholder === 'Search PO#, supplier, location…', `placeholder reads "${placeholder}"`);
  assertTrue(!(await page.locator('#tplSearchClear').isVisible()), 'clear button is hidden while empty');
  assertTrue(!(await page.locator('#tplSearchResults').isVisible()), 'results list is hidden while empty');
  await shot(page, 'empty-box.png');

  // ----- Typing "945": filters chips, shows results list -----
  await search.fill('945');
  await page.waitForTimeout(80);
  assertTrue(await page.locator('#tplSearchClear').isVisible(), 'clear button appears once there is text');
  assertTrue(await page.locator('#tplSearchResults').isVisible(), 'results list appears once there is text');
  assertTrue((await page.locator('[data-tplpo="200"]').count()) === 0, 'PO 200 (no match) is hidden from the grid');
  assertTrue((await page.locator('[data-tplpo="946"]').count()) === 0, 'PO 946 (no match for "945") is hidden from the grid');
  assertTrue(await page.locator('[data-tplpo="945"]').isVisible(), 'PO 945 chip stays visible');
  const row945 = page.locator('#tplSearchResults [data-tplsearch-po="945"]');
  assertTrue(await row945.isVisible(), 'results list shows a row for PO 945');
  const row945Text = await row945.innerText();
  console.log(`row text: "${row945Text}"`);
  assertTrue(row945Text.includes("PO 945 · Tuffy's · ONT · Tue 12/29"), 'row reads "[status] PO 945 · Tuffy\'s · ONT · Tue 12/29"');
  await shot(page, 'typed-945-results.png');

  // ----- Clicking a result from another month: PO 941 is in January, current view is December -----
  await search.fill('941');
  await page.waitForTimeout(80);
  const periodBefore = await page.locator('#tplPeriodLabel').innerText();
  console.log(`period before click: "${periodBefore}"`);
  assertTrue(periodBefore.includes('December'), 'still viewing December before clicking the January PO');
  await page.click('#tplSearchResults [data-tplsearch-po="941"]');
  await page.waitForSelector('#tplEventOverlay.on');
  const periodAfter = await page.locator('#tplPeriodLabel').innerText();
  console.log(`period after click: "${periodAfter}"`);
  assertTrue(periodAfter.includes('January'), 'clicking the PO 941 result jumps the calendar to January');
  assertTrue((await page.locator('#tplEvTitle').innerText()).includes('941'), 'the popup opened is for PO 941');
  assertTrue(await page.locator('[data-tplpo="941"].tpl-chip-flash').count() === 1, 'the PO 941 chip is highlighted after the jump');
  await shot(page, 'click-result-other-month-popup.png');
  await page.click('#tplEvCancel');
  await page.waitForSelector('#tplEventOverlay', { state: 'hidden' });

  // ----- No-match message -----
  await search.fill('zzz-nope');
  await page.waitForTimeout(80);
  const noMatchText = await page.locator('#tplSearchResults').innerText();
  console.log(`no-match text: "${noMatchText}"`);
  assertTrue(noMatchText.includes("No 3PL POs match 'zzz-nope'"), 'shows the no-match message with the typed query');
  await shot(page, 'no-match.png');

  // ----- Esc clears the box -----
  await search.press('Escape');
  await page.waitForTimeout(80);
  assertTrue((await search.inputValue()) === '', 'Esc clears the search box');
  assertTrue(!(await page.locator('#tplSearchResults').isVisible()), 'results list hides again after Esc');
  assertTrue(await page.locator('[data-tplpo="941"]').isVisible(), 'all chips are back after clearing (still viewing January, where PO 941 lives)');

  // ----- Dark theme (app is dark-only; colorScheme:'dark' context already applied throughout) -----
  await shot(page, 'dark-theme.png');

  // ----- 0 writes for the whole search flow -----
  assertTrue(writeLog.length === 0, 'typing, viewing results, clicking a result, and clearing made 0 writes total');

  try { await ctx.close(); } catch (e) { console.log('ctx.close() warning:', e.message); }
  try { await browser.close(); } catch (e) { console.log('browser.close() warning:', e.message); }
}

run().catch((e) => { console.error(e); process.exit(1); });
