// Dev-only Playwright smoke check for the duplicate-PO flag (docs/TASK.md): a PO that's on both
// the main ARC calendar (as an inbound/ib_tent event) and in 3PL Inbound at the same time.
// NOT run in CI, NOT a jsdom replacement — it drives a real browser against a local `npm run dev`
// server for a visual/behavioral sanity check during manual QA.
//
// Safety: every Supabase REST call is intercepted by `stubSupabase` and served from the fixed
// in-memory fixtures below. Any non-GET request is short-circuited to `{}` before it reaches the
// network, so this script can NEVER write to a real database no matter what env it's pointed at.
//
// Usage:
//   npm run dev -- -p 3001 &            # start a dev server (uses .env.local's fake Supabase URL)
//   node scripts/verify-tpl-dup-po.mjs
//
// Requires the `playwright-core` devDependency (already in package.json) plus a local Chrome/
// Chromium binary — set PLAYWRIGHT_CHROME_PATH to override the default macOS Google Chrome path.
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const BASE = process.env.LH_VERIFY_BASE_URL || 'http://localhost:3001';
const CHROME_PATH = process.env.PLAYWRIGHT_CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'screenshots', 'tpl-dup-po');
fs.mkdirSync(OUT, { recursive: true });

const now = new Date('2026-12-21T12:00:00.000Z'); // a Monday, matches docs/TASK.md's "12/22" check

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

// The 3 live duplicates from docs/TASK.md (12/22 check), plus one clean (non-duplicated) PO on
// each side so the "not everything is flagged" behavior is visible too.
let tplItems = [
  tplRow({ po: '945', location_code: 'ABONTARIO', arrival_date: '2026-12-29', type: 'tentative', supplier: "Tuffy's" }),
  tplRow({ po: '941', location_code: 'ABFTWORTH', arrival_date: '2026-12-29', type: 'confirmed', supplier: "Tuffy's" }),
  tplRow({ po: '946', location_code: 'ABONTARIO', arrival_date: '2026-12-29', type: 'tentative', supplier: "Tuffy's" }),
  tplRow({ po: '912', location_code: 'TQL', arrival_date: '2026-12-30', type: 'tentative', supplier: 'Misc Supplier' }),
];

let events = [
  eventRow({ id: 1, type: 'inbound', date: '2026-12-29', po: "Tuffy's 945 8am" }),
  eventRow({ id: 2, type: 'inbound', date: '2027-01-04', po: "Tuffy's 941 8 am" }),
  eventRow({ id: 3, type: 'ib_tent', date: '2027-01-04', po: 'Tuffy,s 946' }),
  eventRow({ id: 4, type: 'inbound', date: '2026-12-29', po: 'EA 757' }),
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

async function openApp(page) {
  await freezeClock(page);
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForSelector('#calDupBanner', { timeout: 10000 });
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
  await openApp(page);

  // ----- 0 writes on page load (docs/TASK.md hard rule): computing/rendering the duplicate-PO
  // flag from already-loaded data must never itself trigger a write. -----
  assertTrue(writeLog.length === 0, 'booting the app and computing the duplicate-PO flag makes 0 writes');

  // ----- Banner on the main calendar -----
  const calBanner = page.locator('#calDupBanner');
  assertTrue(await calBanner.isVisible(), 'calendar banner is visible on load');
  const calBannerText = await calBanner.innerText();
  console.log(`calendar banner text: "${calBannerText}"`);
  assertTrue(calBannerText.includes('3 POs'), 'calendar banner reports 3 POs');
  assertTrue(calBannerText.includes('945') && calBannerText.includes('941') && calBannerText.includes('946'), 'calendar banner lists 945, 941, 946');
  await shot(page, 'banner-on-calendar.png');

  // ----- Flagged calendar event tile -----
  const calBadge = page.locator('[data-ev="1"] .dup-po-badge');
  assertTrue(await calBadge.isVisible(), 'the calendar event tile for PO 945 shows the ⚠ badge');
  const calBadgeTitle = await calBadge.getAttribute('title');
  console.log(`calendar badge tooltip: "${calBadgeTitle}"`);
  assertTrue(calBadgeTitle.includes('945') && calBadgeTitle.includes('3PL Inbound'), 'calendar badge tooltip names the PO and 3PL Inbound');
  await page.locator('[data-ev="1"]').screenshot({ path: path.join(OUT, 'flagged-calendar-event.png') });
  assertTrue((await page.locator('[data-ev="4"] .dup-po-badge').count()) === 0, 'a non-duplicated calendar event (EA 757) is not badged');

  // ----- Banner + flagged chip on the 3PL Inbound tab -----
  await page.click('[data-tab="tpl"]');
  await page.waitForSelector('#tplCalMonth .tpl-chip', { timeout: 10000 });
  const tplBanner = page.locator('#tplDupBanner');
  assertTrue(await tplBanner.isVisible(), '3PL tab banner is visible');
  await shot(page, 'banner-on-3pl-tab.png');

  const chip945 = page.locator('[data-tplpo="945"]');
  const tplBadge = chip945.locator('.dup-po-badge');
  assertTrue(await tplBadge.isVisible(), 'the 3PL chip for PO 945 shows the ⚠ badge');
  const tplBadgeTitle = await tplBadge.getAttribute('title');
  console.log(`3PL chip badge tooltip: "${tplBadgeTitle}"`);
  assertTrue(tplBadgeTitle.includes('945') && tplBadgeTitle.includes('ARC calendar'), '3PL chip badge tooltip names the PO and the ARC calendar');
  await chip945.screenshot({ path: path.join(OUT, 'flagged-3pl-chip.png') });
  assertTrue((await page.locator('[data-tplpo="912"] .dup-po-badge').count()) === 0, 'a non-duplicated 3PL chip (912) is not badged');

  // ----- Popup warning line -----
  await chip945.click();
  await page.waitForSelector('#tplEventOverlay.on');
  const warning = page.locator('#tplEvDupWarning');
  assertTrue(await warning.isVisible(), 'the 3PL popup for PO 945 shows the warning line');
  const warningText = await warning.innerText();
  console.log(`popup warning text: "${warningText}"`);
  assertTrue(warningText.includes('12/29') && warningText.includes("Tuffy's 945 8am"), 'popup warning names the matching calendar event date + title');
  await shot(page, 'popup-warning.png');
  await page.click('#tplEvCancel');
  await page.waitForSelector('#tplEventOverlay', { state: 'hidden' });

  // ----- Banner jump: click a PO in the banner, lands on that PO's popup -----
  await page.click('[data-tab="cal"]');
  await page.waitForTimeout(50);
  await page.click('#calDupBanner [data-duppo-jump="946"]');
  await page.waitForSelector('#tplEventOverlay.on');
  assertTrue(await page.locator('#panel-tpl').evaluate((el) => el.classList.contains('on')), 'clicking a PO in the banner switches to the 3PL tab');
  const jumpWarning = await page.locator('#tplEvDupWarning').innerText();
  assertTrue(jumpWarning.includes('946'), 'the jump opened the correct PO (946) popup, with its own warning line');
  await page.click('#tplEvCancel');
  await page.waitForSelector('#tplEventOverlay', { state: 'hidden' });

  // ----- Live update: marking PO 945 Received removes the flag everywhere, no reload. This does
  // write (received_manual), same as a real user action — but stubSupabase still guarantees the
  // write never reaches a real database, no matter what env this script is pointed at. -----
  writeLog.length = 0;
  await chip945.click();
  await page.waitForSelector('#tplEventOverlay.on');
  await page.click('[data-tplstatus="received"]');
  await page.waitForTimeout(100);
  assertTrue(writeLog.length === 1, 'marking Received makes exactly the one expected write, safely intercepted before any real network call');
  await page.click('#tplEvCancel');
  await page.waitForSelector('#tplEventOverlay', { state: 'hidden' });
  assertTrue((await page.locator('[data-tplpo="945"] .dup-po-badge').count()) === 0, 'PO 945 chip badge disappears live once marked Received');
  const tplBannerAfter = await page.locator('#tplDupBanner').innerText();
  assertTrue(!tplBannerAfter.includes('945'), '945 drops out of the 3PL banner live, no reload');
  await page.click('[data-tab="cal"]');
  assertTrue((await page.locator('[data-ev="1"] .dup-po-badge').count()) === 0, 'the matching calendar event badge also disappears live, no reload');
  await shot(page, 'dark-theme-after-fix.png');

  try { await ctx.close(); } catch (e) { console.log('ctx.close() warning:', e.message); }
  try { await browser.close(); } catch (e) { console.log('browser.close() warning:', e.message); }
}

run().catch((e) => { console.error(e); process.exit(1); });
